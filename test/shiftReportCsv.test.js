import assert from 'node:assert/strict'
import test from 'node:test'
import { createInitialState } from '../shared/balancing.js'
import { createShiftReportRows, serializeShiftReportCsv } from '../src/services/shiftReportCsv.js'

function closedReport() {
  const state = createInitialState()
  state.shift.status = 'closed'
  state.staff[0].credits[0].company = 'CityLink, "North"'
  state.staff[0].expenses.push({ id: 'expense-2', note: 'Oil, filters', amount: '2 * 15000' })
  state.transactions.push({ id: 'TXN-NEW-0012', provider: 'NewPay', reference: '•• 0012', amount: '45500', status: 'available', staffId: '' })
  return state
}

test('closed shift CSV contains all operational transactions and attendee summaries', () => {
  const rows = createShiftReportRows(closedReport())
  const types = new Set(rows.map((row) => row.record_type))
  assert.ok(types.has('NOZZLE_SALE'))
  assert.ok(types.has('CASH_DROP'))
  assert.ok(types.has('CREDIT_INVOICE'))
  assert.ok(types.has('OTHER_EXPENSE'))
  assert.ok(types.has('FUEL_CARD_SALE'))
  assert.ok(types.has('FUEL_CARD_TOPUP'))
  assert.ok(types.has('CASHLESS_PAYMENT'))
  assert.ok(types.has('ATTENDANT_BALANCE'))
  assert.ok(types.has('SHIFT_TOTAL'))
  assert.equal(rows.find((row) => row.record_type === 'CREDIT_INVOICE').company, 'CityLink, "North"')
  assert.equal(rows.find((row) => row.record_type === 'CREDIT_INVOICE').account, 'Accounts Receivable')
  assert.equal(rows.find((row) => row.record_type === 'OTHER_EXPENSE').account, 'Other Expenses')
  assert.equal(rows.find((row) => row.reference === 'expense-2').amount_ugx, 30000)
  assert.equal(rows.find((row) => row.transaction_id === 'TXN-NEW-0012').status, 'available')
})

test('CSV serializer quotes comma, quote, and newline values safely', () => {
  const csv = serializeShiftReportCsv(closedReport())
  assert.match(csv, /"CityLink, ""North"""/)
  assert.match(csv, /record_type,account,station,station_code,shift_id/)
  assert.match(csv, /\r\n/)
})

test('CSV export uses the active cash-count method and preserves archived station metadata', () => {
  const state = closedReport()
  state.staff[0].cashExpression = '400000 + 2 × 10000'
  state.staff[0].denominations['50000'] = '1'
  const rows = createShiftReportRows({
    id: state.shift.id,
    name: state.shift.name,
    date: state.shift.date,
    station: state.station,
    staff: state.staff,
    meterRows: state.meterRows,
    pumpGroups: state.pumpGroups,
    transactions: state.transactions,
    totals: { sales: 0, demanded: 0, counted: 0 },
  })
  assert.ok(rows.some((row) => row.record_type === 'CASH_COUNT_EXPRESSION'))
  assert.ok(!rows.some((row) => row.record_type === 'CASH_DENOMINATION'))
  assert.equal(rows[0].station, state.station.name)
  assert.equal(rows[0].station_code, state.station.code)
})
