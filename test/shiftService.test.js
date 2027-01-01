import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { JsonStateRepository } from '../server/infrastructure/jsonStateRepository.js'
import { ShiftError, ShiftService } from '../server/application/shiftService.js'

async function temporaryService(operation) {
  const directory = await mkdtemp(join(tmpdir(), 'pumpdesk-test-'))
  try {
    const service = new ShiftService(new JsonStateRepository(join(directory, 'state.json')))
    await operation(service)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('closing then starting a shift carries every nozzle meter forward and clears adjustments', async () => {
  await temporaryService(async (service) => {
    const first = await service.getState()
    const previousClosings = new Map(first.meterRows.map((row) => [row.id, row.closing]))
    const groups = first.pumpGroups
    const closed = await service.closeShift()
    assert.deepEqual(closed.history[0].station, first.station)
    const next = await service.startShift({ name: 'Night shift', date: '2026-12-29' })

    assert.equal(next.shift.name, 'Night shift')
    assert.equal(next.shift.status, 'open')
    assert.equal(next.history.length, 1)
    assert.deepEqual(next.pumpGroups, groups)
    assert.deepEqual(next.transactions, [])
    assert.ok(next.meterRows.every((row) => row.opening === previousClosings.get(row.id)))
    assert.ok(next.meterRows.every((row) => row.closing === previousClosings.get(row.id)))
    assert.ok(next.staff.every((person) => person.drops.length === 0 && person.credits.length === 0 && person.expenses.length === 0 && person.cashless.length === 0))
  })
})

test('transaction IDs must be unique before state is persisted', async () => {
  await temporaryService(async (service) => {
    const state = await service.getState()
    state.transactions.push({ ...state.transactions[0], id: state.transactions[0].id.toLowerCase() })
    await assert.rejects(service.updateState(state), (error) => error instanceof ShiftError && error.statusCode === 409)
  })
})

test('transaction IDs from previous shifts cannot be re-added to the active register', async () => {
  await temporaryService(async (service) => {
    const closed = await service.closeShift('owner')
    const previousTransaction = closed.history[0].transactions[0]
    await service.startShift({ name: 'Next shift', date: '2026-12-30' })
    const next = await service.getState()
    next.transactions.push({ ...previousTransaction, status: 'available', staffId: '' })
    await assert.rejects(service.updateState(next), (error) => error instanceof ShiftError && error.statusCode === 409)
  })
})

test('a closed shift cannot be edited or closed twice', async () => {
  await temporaryService(async (service) => {
    await service.closeShift()
    await assert.rejects(service.closeShift(), (error) => error instanceof ShiftError && error.statusCode === 409)
    await assert.rejects(service.updateState(await service.getState()), (error) => error instanceof ShiftError && error.statusCode === 409)
  })
})

test('a shift cannot close while a nozzle is unassigned', async () => {
  await temporaryService(async (service) => {
    const state = await service.getState()
    state.meterRows[0].staffId = ''
    await service.updateState(state)
    await assert.rejects(service.closeShift(), (error) => error instanceof ShiftError && error.statusCode === 409)
  })
})

test('removing an attendant preserves that person in history but excludes them from the next shift', async () => {
  await temporaryService(async (service) => {
    const first = await service.getState()
    const sarah = first.staff.find((person) => person.id === 'sarah')
    first.staffArchive = [sarah]
    first.staff = first.staff.filter((person) => person.id !== 'sarah')
    first.meterRows = first.meterRows.map((row) => row.staffId === 'sarah' ? { ...row, staffId: 'daniel' } : row)
    first.pumpGroups = first.pumpGroups.map((group) => group.staffId === 'sarah' ? { ...group, staffId: 'daniel' } : group)
    first.transactions = first.transactions.map((transaction) => transaction.staffId === 'sarah' ? { ...transaction, staffId: '', status: 'available' } : transaction)
    await service.updateState(first)

    const closed = await service.closeShift('owner')
    assert.ok(closed.history[0].staff.some((person) => person.id === 'sarah'))

    const next = await service.startShift({ name: 'Next shift', date: '2027-01-02' })
    assert.ok(!next.staff.some((person) => person.id === 'sarah'))
  })
})

test('a removed attendant can be restored with the same identity without duplicating the roster', async () => {
  await temporaryService(async (service) => {
    const state = await service.getState()
    const sarah = state.staff.find((person) => person.id === 'sarah')
    state.staff = state.staff.filter((person) => person.id !== 'sarah')
    state.staffArchive = [sarah]
    await service.updateState(state)

    const restored = await service.getState()
    const alreadyActive = restored.staffArchive.find((person) => person.id === 'sarah')
    restored.staffArchive = restored.staffArchive.filter((person) => person.id !== 'sarah')
    restored.staff = [...restored.staff, alreadyActive]
    await service.updateState(restored)

    const finalState = await service.getState()
    assert.equal(finalState.staff.filter((person) => person.id === 'sarah').length, 1)
    assert.equal(finalState.staffArchive.length, 0)
  })
})

test('pump group assignments must reference an attendant on the station roster', async () => {
  await temporaryService(async (service) => {
    const state = await service.getState()
    state.pumpGroups[0].staffId = 'not-on-roster'
    await assert.rejects(service.updateState(state), (error) => error instanceof ShiftError && error.statusCode === 400)
  })
})

test('only the account that closed a shift can edit its archived snapshot', async () => {
  await temporaryService(async (service) => {
    const closed = await service.closeShift('owner-user')
    const original = closed.history[0]
    const snapshot = {
      staff: original.staff,
      meterRows: original.meterRows.map((row, index) => index === 0 ? { ...row, closing: '18650' } : row),
      pumpGroups: original.pumpGroups,
      transactions: original.transactions,
    }
    await assert.rejects(service.updateArchivedShift(original.id, snapshot, 'another-user'), (error) => error instanceof ShiftError && error.statusCode === 403)
    const saved = await service.updateArchivedShift(original.id, snapshot, 'owner-user')
    assert.equal(saved.history[0].meterRows[0].closing, '18650')
    assert.equal(saved.shift.status, 'closed')
  })
})
