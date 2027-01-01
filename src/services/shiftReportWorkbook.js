import ExcelJS from 'exceljs'
import { amount, managerCashTotal, money, shiftTotals, staffTotals } from '../../shared/balancing.js'
import { createShiftReportRows } from './shiftReportCsv.js'

const HEADER_FILL = 'FF3B2850'
const HEADER_TEXT = 'FFFFFFFF'

export async function createShiftReportWorkbook(report) {
  const workbook = new ExcelJS.Workbook()
  const shift = report.shift ?? { id: report.id, name: report.name, date: report.date, status: 'closed' }
  const totals = report.totals ?? shiftTotals(report)
  workbook.creator = 'SHIFTS'
  workbook.subject = `Shift close-out ${shift.name}`
  workbook.title = `${report.station?.name ?? 'Station'} ${shift.name} report`
  workbook.created = new Date()

  const meterRows = report.meterRows.map((meter) => {
    const litres = Math.max(0, amount(meter.closing) - amount(meter.opening))
    return [
      report.pumpGroups.find((group) => group.id === meter.groupId)?.label ?? meter.groupId,
      meter.label,
      meter.product,
      amount(meter.opening),
      amount(meter.closing),
      litres,
      amount(meter.price),
      Math.round(litres * amount(meter.price)),
      report.staff.find((person) => person.id === meter.staffId)?.name ?? 'Unassigned',
    ]
  })
  addSheet(workbook, 'Meter Readings', [
    'Pump Group', 'Nozzle', 'Product', 'Opening Meter', 'Closing Meter',
    'Litres Sold', 'Price / Litre (UGX)', 'Pump Sales (UGX)', 'Assigned Attendant',
  ], meterRows, [18, 18, 14, 18, 18, 14, 20, 20, 26], { totalColumn: 7, totalLabelColumn: 0, totalLabel: 'TOTAL PUMP SALES', total: Math.round(totals.sales) })

  const balanceRows = report.staff.map((person) => {
    const balance = staffTotals(person, report)
    return [
      person.name,
      Math.max(0, -balance.difference),
      Math.max(0, balance.difference),
      Math.round(balance.demanded),
      Math.round(balance.counted),
      Math.round(balance.sales),
      Math.round(balance.drops),
      amount(person.cardSales),
      amount(person.cardTopups),
      Math.round(balance.cashless),
      Math.round(balance.credits),
      Math.round(balance.expenses),
      balance.hasCounted ? (balance.difference === 0 ? 'Balanced' : 'Review variance') : 'Not counted',
    ]
  })
  addSheet(workbook, 'Attendant Balances', [
    'Attendant', 'Shortage (UGX)', 'Excess (UGX)', 'Cash Demanded (UGX)',
    'Cash Received (UGX)', 'Sales (UGX)', 'Cash Drops (UGX)',
    'Fuel Card Sales (UGX)', 'Fuel Card Top-ups (UGX)', 'Cashless (UGX)',
    'Invoices (UGX)', 'Other Expenses (UGX)', 'Status',
  ], balanceRows, [26, 19, 19, 22, 22, 19, 19, 22, 24, 19, 19, 22, 18], {
    totalLabelColumn: 0,
    totalLabel: 'SHIFT TOTAL',
    totalValues: {
      1: Math.max(0, Math.round(totals.demanded) - Math.round(totals.counted)),
      2: Math.max(0, Math.round(totals.counted) - Math.round(totals.demanded)),
      3: Math.round(totals.demanded),
      4: Math.round(totals.counted),
      5: Math.round(totals.sales),
      6: Math.round(totals.staff.reduce((sum, person) => sum + person.drops, 0)),
      9: Math.round(totals.staff.reduce((sum, person) => sum + person.cashless, 0)),
      10: Math.round(totals.staff.reduce((sum, person) => sum + person.credits, 0)),
      11: Math.round(totals.staff.reduce((sum, person) => sum + person.expenses, 0)),
    },
  })

  const reportRows = createShiftReportRows(report)
  const adjustmentRows = reportRows.filter((row) => [
    'CASH_DROP', 'FUEL_CARD_SALE', 'FUEL_CARD_TOPUP',
  ].includes(row.record_type)).map((row) => [
    row.record_type,
    row.account,
    row.attendant,
    row.company,
    row.vehicle,
    row.product,
    row.litres,
    row.unit_price,
    row.reference,
    row.description,
    amount(row.amount_ugx),
  ])
  addSheet(workbook, 'Adjustments & Invoices', [
    'Type', 'Suggested Account', 'Attendant', 'Company', 'Vehicle Plate',
    'Product', 'Litres', 'Price / Litre', 'Reference', 'Narration', 'Amount (UGX)',
  ], adjustmentRows, [22, 25, 26, 28, 19, 14, 14, 17, 24, 32, 20])

  const invoiceRows = report.staff.flatMap((person) => person.credits.map((invoice) => [
    invoice.company,
    invoice.vehicle,
    invoice.product,
    amount(invoice.litres),
    amount(invoice.price),
    Math.round(amount(invoice.litres) * amount(invoice.price)),
    person.name,
  ]))
  addSheet(workbook, 'Credit Invoices', [
    'Company', 'Vehicle Plate', 'Product', 'Litres', 'Price / Litre (UGX)', 'Amount (UGX)', 'Attendant',
  ], invoiceRows, [30, 20, 14, 14, 21, 20, 26])

  const expenseRows = report.staff.flatMap((person) => person.expenses.map((expense) => [
    expense.note,
    amount(expense.amount),
    person.name,
  ]))
  addSheet(workbook, 'Expenses', [
    'Narration', 'Amount (UGX)', 'Attendant',
  ], expenseRows, [44, 20, 26])

  const generalManagerCash = report.shift?.managerCash ?? report.managerCash
  const managerCashReport = generalManagerCash ? {
    ...report,
    shift: { ...report.shift, managerCash: generalManagerCash },
  } : report
  const managerCash = managerCashTotal(managerCashReport)
  const cashCountRows = reportRows.filter((row) => [
    'CASH_DENOMINATION', 'CASH_COUNT_EXPRESSION', 'ATTENDANT_BALANCE',
  ].includes(row.record_type)).map((row) => [
    row.attendant,
    row.record_type,
    row.unit_price,
    row.quantity,
    row.description,
    row.cash_counted_ugx ?? row.amount_ugx,
    row.variance_ugx,
    row.status,
  ])
  const managerCashRows = [
    ['Shift General Count', 'Denominations', '', '', '', Math.round(managerCash.denominationCount), report.shift?.name ?? report.name ?? '', 'General'],
    ['Shift General Count', 'Expression / Other', '', '', managerCashReport.shift?.managerCash?.cashExpression ?? '', Math.round(managerCash.expressionCount), '', 'General'],
    ['Shift General Total', 'Combined', '', '', '', Math.round(managerCash.counted), managerCash.hasCounted ? 'Entered' : 'Not entered', managerCash.counted === totals.demanded ? 'Balanced' : 'Review'],
  ]
  addSheet(workbook, 'Cash Counts', [
    'Attendant', 'Count Type', 'Denomination (UGX)', 'Quantity',
    'Expression / Note', 'Counted Amount (UGX)', 'Variance / Shift', 'Status',
  ], [...managerCashRows, ...cashCountRows], [26, 24, 22, 14, 36, 24, 24, 20])

  const cashlessRows = report.transactions.map((transaction) => [
    transaction.id,
    transaction.provider,
    transaction.reference,
    report.staff.find((person) => person.id === transaction.staffId)?.name ?? '',
    amount(transaction.amount),
    transaction.status,
  ])
  addSheet(workbook, 'Cashless', [
    'Full Transaction ID', 'Provider', 'Reference', 'Assigned Attendant', 'Amount (UGX)', 'Status',
  ], cashlessRows, [32, 20, 18, 28, 20, 16])

  const summaryRows = [
    ['Site Location', report.station?.name ?? ''],
    ['Station Code', report.station?.code ?? ''],
    ['Shift', shift.name],
    ['Shift Date', shift.date],
    ['Shift Status', shift.status],
    ['Started At', shift.startedAt ?? ''],
    ['Closed At', shift.closedAt ?? ''],
    ['Total Pump Sales (UGX)', Math.round(totals.sales)],
    ['Total Cash Demanded (UGX)', Math.round(totals.demanded)],
    ['Total Cash Received (UGX)', Math.round(totals.counted)],
    ['Shift Shortage (UGX)', Math.max(0, Math.round(totals.demanded) - Math.round(totals.counted))],
    ['Shift Excess (UGX)', Math.max(0, Math.round(totals.counted) - Math.round(totals.demanded))],
    ['Attendants', report.staff.map((person) => person.name).join(', ')],
  ]
  addSheet(workbook, 'Shift Summary', ['Item', 'Value'], summaryRows, [32, 64])

  return workbook.xlsx.writeBuffer()
}

export async function downloadShiftReportWorkbook(report) {
  const buffer = await createShiftReportWorkbook(report)
  const safeName = `${report.station?.code ?? 'station'}-${report.shift?.date ?? report.date}-${report.shift?.name ?? report.name}`
    .toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '')
  const file = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = `${safeName}-report.xlsx`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return link.download
}

function addSheet(workbook, name, headers, rows, widths, totalOptions = {}) {
  const worksheet = workbook.addWorksheet(name)
  worksheet.addRow(headers)
  for (const row of rows) worksheet.addRow(row)
  worksheet.views = [{ state: 'frozen', ySplit: 1 }]
  worksheet.autoFilter = { from: 'A1', to: `${columnName(headers.length)}${Math.max(1, rows.length + 1)}` }
  worksheet.columns = widths.map((width) => ({ width }))
  const header = worksheet.getRow(1)
  header.height = 28
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } }
    cell.font = { name: 'Century Gothic', bold: true, color: { argb: HEADER_TEXT }, size: 11 }
    cell.alignment = { vertical: 'middle', wrapText: true }
  })
  for (let rowIndex = 2; rowIndex <= worksheet.rowCount; rowIndex += 1) {
    const row = worksheet.getRow(rowIndex)
    row.eachCell((cell) => {
      cell.font = { name: 'Century Gothic', size: 10, color: { argb: 'FF302638' } }
      cell.alignment = { vertical: 'middle' }
      if (rowIndex % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F1F8' } }
    })
  }
  if (totalOptions.totalLabel) {
    const row = worksheet.addRow([])
    if (totalOptions.totalColumn !== undefined) {
      row.getCell(totalOptions.totalLabelColumn + 1).value = totalOptions.totalLabel
      row.getCell(totalOptions.totalColumn + 1).value = totalOptions.total
    } else {
      row.getCell(totalOptions.totalLabelColumn + 1).value = totalOptions.totalLabel
      for (const [column, value] of Object.entries(totalOptions.totalValues ?? {})) row.getCell(Number(column) + 1).value = value
    }
    row.eachCell((cell) => {
      cell.font = { name: 'Century Gothic', bold: true, color: { argb: 'FF3B2850' } }
      cell.border = { top: { style: 'thin', color: { argb: 'FF9D8AAA' } } }
    })
  }
}

function columnName(number) {
  let value = number
  let result = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    result = String.fromCharCode(65 + remainder) + result
    value = Math.floor((value - 1) / 26)
  }
  return result
}

export { money }
