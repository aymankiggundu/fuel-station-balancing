import { randomUUID } from 'node:crypto'
import { clearShiftAdjustments, shiftTotals } from '../../shared/balancing.js'

export class ShiftService {
  constructor(repository) {
    this.repository = repository
    this.pendingWrite = Promise.resolve()
  }

  async getState() {
    return this.repository.load()
  }

  async updateState(nextState) {
    return this.serialize(async () => {
      const current = await this.repository.load()
      if (current.shift.status !== 'open') throw new ShiftError('Start a new shift before editing station data.', 409)
      validateState(nextState)
      const saved = {
        ...nextState,
        shift: { ...current.shift, name: nextState.shift.name, date: nextState.shift.date },
        history: current.history,
        revision: (current.revision ?? 0) + 1,
      }
      await this.repository.save(saved)
      return saved
    })
  }

  async closeShift(closedBy) {
    return this.serialize(async () => {
      const state = await this.repository.load()
      if (state.shift.status !== 'open') throw new ShiftError('This shift is already closed.', 409)
      if (state.meterRows.some((row) => !row.staffId)) throw new ShiftError('Assign every nozzle to an attendant before closing this shift.', 409)
      const closedAt = new Date().toISOString()
      const snapshotStaff = [...state.staff, ...(state.staffArchive ?? [])].filter((person, index, all) => all.findIndex((candidate) => candidate.id === person.id) === index)
      const record = {
        id: state.shift.id,
        station: state.station,
        closedBy,
        shift: state.shift,
        name: state.shift.name,
        date: state.shift.date,
        startedAt: state.shift.startedAt,
        closedAt,
        status: 'closed',
        totals: shiftTotals({ ...state, staff: snapshotStaff }),
        staff: snapshotStaff,
        meterRows: state.meterRows,
        pumpGroups: state.pumpGroups,
        transactions: state.transactions,
      }
      const saved = {
        ...state,
        revision: (state.revision ?? 0) + 1,
        shift: { ...state.shift, status: 'closed', closedAt },
        history: [record, ...state.history],
      }
      await this.repository.save(saved)
      return saved
    })
  }

  async startShift({ name, date }) {
    return this.serialize(async () => {
      const state = await this.repository.load()
      if (state.shift.status !== 'closed') throw new ShiftError('Close the current shift before starting another.', 409)
      const shiftName = String(name ?? '').trim()
      const shiftDate = String(date ?? '').trim()
      if (!shiftName || !/^\d{4}-\d{2}-\d{2}$/.test(shiftDate) || Number.isNaN(Date.parse(`${shiftDate}T00:00:00Z`))) {
        throw new ShiftError('A shift name and valid shift date are required.', 400)
      }
      const startedAt = new Date().toISOString()
      const saved = {
        ...state,
        revision: (state.revision ?? 0) + 1,
        shift: {
          id: randomUUID(), name: shiftName, date: shiftDate, status: 'open', startedAt, closedAt: null, previousShiftId: state.shift.id,
          managerCash: { denominations: Object.fromEntries([50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100].map((value) => [value, ''])), cashExpression: '' },
          cardSales: '0', cardTopups: '0', cardAssignments: {},
        },
        staffArchive: [],
        staff: clearShiftAdjustments(state.staff),
        meterRows: state.meterRows.map((row) => ({ ...row, opening: row.closing })),
        transactions: [],
      }
      await this.repository.save(saved)
      return saved
    })
  }

  async updateArchivedShift(shiftId, snapshot, userId) {
    return this.serialize(async () => {
      const state = await this.repository.load()
      const archived = state.history.find((record) => record.id === shiftId)
      if (!archived) throw new ShiftError('Archived shift not found.', 404)
      if (!archived.closedBy || archived.closedBy !== userId) throw new ShiftError('Only the account that closed this shift can edit it.', 403)
      const updatedSnapshot = {
        ...archived,
        staff: snapshot.staff,
        meterRows: snapshot.meterRows,
        pumpGroups: snapshot.pumpGroups,
        transactions: snapshot.transactions,
      }
      validateState({
        ...state,
        ...updatedSnapshot,
        shift: { ...state.shift, status: 'open' },
        history: state.history,
      }, { ignoreArchivedShiftId: shiftId })
      const revisedState = {
        ...state,
        revision: (state.revision ?? 0) + 1,
        history: state.history.map((record) => record.id === shiftId
          ? { ...updatedSnapshot, totals: shiftTotals(updatedSnapshot) }
          : record),
      }
      await this.repository.save(revisedState)
      return revisedState
    })
  }

  serialize(operation) {
    const result = this.pendingWrite.then(operation, operation)
    this.pendingWrite = result.catch(() => {})
    return result
  }
}

export class ShiftError extends Error {
  constructor(message, statusCode = 400) {
    super(message)
    this.statusCode = statusCode
  }
}

function validateState(state, { ignoreArchivedShiftId = '' } = {}) {
  if (!state || !Array.isArray(state.staff) || !Array.isArray(state.staffArchive ?? []) || !Array.isArray(state.meterRows) || !Array.isArray(state.pumpGroups) || !Array.isArray(state.transactions) || !Array.isArray(state.history) || !state.shift) {
    throw new ShiftError('The submitted station state is incomplete.', 400)
  }
  if (!['open', 'closed'].includes(state.shift.status)) throw new ShiftError('Shift status is invalid.', 400)
  const staffIds = new Set([...state.staff, ...(state.staffArchive ?? [])].map((person) => person.id))
  const groupIds = new Set(state.pumpGroups.map((group) => group.id))
  for (const group of state.pumpGroups) {
    if (group.staffId && !staffIds.has(group.staffId)) throw new ShiftError(`Pump group ${group.label} refers to an unknown attendant.`, 400)
  }
  for (const row of state.meterRows) {
    if (!groupIds.has(row.groupId)) throw new ShiftError(`Meter ${row.label} refers to an unknown pump group.`, 400)
    if (row.staffId && !staffIds.has(row.staffId)) throw new ShiftError(`Meter ${row.label} refers to an unknown attendant.`, 400)
  }
  const transactionIds = state.transactions.map((transaction) => transaction.id.toLowerCase())
  if (new Set(transactionIds).size !== transactionIds.length) throw new ShiftError('Transaction IDs must be unique.', 409)
  const archivedTransactionIds = new Set(state.history.filter((shift) => shift.id !== ignoreArchivedShiftId).flatMap((shift) => shift.transactions.map((transaction) => transaction.id.trim().toLowerCase())))
  if (transactionIds.some((id) => archivedTransactionIds.has(id.trim().toLowerCase()))) {
    throw new ShiftError('Transaction IDs must be unique across all shifts.', 409)
  }
}
