import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import test from 'node:test'
import { createInitialState, staffTotals } from '../shared/balancing.js'
import { createShiftReportWorkbook } from '../src/services/shiftReportWorkbook.js'

test('Excel report creates separate meter, balance, adjustment, cashless, and summary sheets', async () => {
  const state = createInitialState()
  state.shift.status = 'closed'
  const originalDemand = staffTotals(state.staff[0], state).demanded
  state.staff[0].cashExpression = String(Math.round(originalDemand) - 1000)

  const bytes = await createShiftReportWorkbook(state)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(bytes)

  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), [
    'Meter Readings',
    'Attendant Balances',
    'Adjustments & Invoices',
    'Credit Invoices',
    'Expenses',
    'Cash Counts',
    'Cashless',
    'Shift Summary',
  ])
  assert.equal(workbook.getWorksheet('Meter Readings').getCell('A1').value, 'Pump Group')
  assert.equal(workbook.getWorksheet('Attendant Balances').getCell('B2').value, 1000)
  assert.equal(workbook.getWorksheet('Attendant Balances').getCell('A2').value, 'Sarah Namusoke')
  assert.equal(workbook.getWorksheet('Credit Invoices').getCell('A2').value, 'CityLink Logistics')
  assert.equal(workbook.getWorksheet('Credit Invoices').getCell('G2').value, 'Sarah Namusoke')
  assert.equal(workbook.getWorksheet('Expenses').getCell('A2').value, 'Tea & water')
  assert.equal(workbook.getWorksheet('Expenses').getCell('C2').value, 'Sarah Namusoke')
  assert.equal(workbook.getWorksheet('Cashless').getCell('A2').value, 'TXN-843921')
  assert.equal(workbook.getWorksheet('Shift Summary').getCell('A12').value, 'Shift Shortage (UGX)')
})
