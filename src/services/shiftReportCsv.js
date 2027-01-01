import { amount, shiftTotals, staffTotals } from '../../shared/balancing.js'

const COLUMNS = [
  'record_type', 'account', 'station', 'station_code', 'shift_id', 'shift_name', 'shift_date',
  'attendant', 'pump_group', 'nozzle', 'product', 'opening_meter', 'closing_meter',
  'litres', 'unit_price', 'quantity', 'provider', 'transaction_id', 'reference',
  'company', 'vehicle', 'description', 'amount_ugx', 'cash_demanded_ugx',
  'cash_counted_ugx', 'variance_ugx', 'status',
]

export function createShiftReportRows(report) {
  const shift = report.shift ?? { id: report.id, name: report.name, date: report.date, status: 'closed' }
  const rows = []
  const common = {
    station: report.station?.name ?? '',
    station_code: report.station?.code ?? '',
    shift_id: shift.id,
    shift_name: shift.name,
    shift_date: shift.date,
  }
  const add = (record) => rows.push({ ...common, ...record })
  const groupName = (groupId) => report.pumpGroups.find((group) => group.id === groupId)?.label ?? groupId

  for (const meter of report.meterRows) {
    const litres = Math.max(0, amount(meter.closing) - amount(meter.opening))
    add({
      record_type: 'NOZZLE_SALE',
      account: 'Fuel Sales',
      attendant: report.staff.find((person) => person.id === meter.staffId)?.name ?? '',
      pump_group: groupName(meter.groupId),
      nozzle: meter.label,
      product: meter.product,
      opening_meter: meter.opening,
      closing_meter: meter.closing,
      litres,
      unit_price: amount(meter.price),
      amount_ugx: Math.round(litres * amount(meter.price)),
      status: meter.staffId ? 'assigned' : 'unassigned',
    })
  }

  for (const person of report.staff) {
    for (const drop of person.drops) add({ record_type: 'CASH_DROP', account: 'Cash Deposited', attendant: person.name, reference: drop.id, description: drop.note, amount_ugx: amount(drop.amount) })
    for (const invoice of person.credits) add({
      record_type: 'CREDIT_INVOICE', attendant: person.name, reference: invoice.id,
      account: 'Accounts Receivable',
      company: invoice.company, vehicle: invoice.vehicle, product: invoice.product,
      litres: amount(invoice.litres), unit_price: amount(invoice.price),
      amount_ugx: Math.round(amount(invoice.litres) * amount(invoice.price)), status: 'credit',
    })
    for (const expense of person.expenses) add({ record_type: 'OTHER_EXPENSE', account: 'Other Expenses', attendant: person.name, reference: expense.id, description: expense.note, amount_ugx: amount(expense.amount) })
    if (amount(person.cardSales)) add({ record_type: 'FUEL_CARD_SALE', account: 'Fuel Card Sales', attendant: person.name, description: 'Fuel card sales', amount_ugx: amount(person.cardSales) })
    if (amount(person.cardTopups)) add({ record_type: 'FUEL_CARD_TOPUP', account: 'Fuel Card Top-ups', attendant: person.name, description: 'Fuel card top-ups', amount_ugx: amount(person.cardTopups) })
    if (person.cashExpression.trim()) {
      add({ record_type: 'CASH_COUNT_EXPRESSION', account: 'Cash Counted', attendant: person.name, description: person.cashExpression, amount_ugx: amount(person.cashExpression) })
    } else {
      for (const denomination of Object.keys(person.denominations)) {
        const quantity = amount(person.denominations[denomination])
        if (quantity) add({ record_type: 'CASH_DENOMINATION', account: 'Cash Counted', attendant: person.name, unit_price: Number(denomination), quantity, amount_ugx: Number(denomination) * quantity })
      }
    }
    const totals = staffTotals(person, report)
    add({
      record_type: 'ATTENDANT_BALANCE',
      account: 'Cash Demand',
      attendant: person.name,
      description: 'Sales - drops + card net - cashless - credits - other expenses',
      cash_demanded_ugx: Math.round(totals.demanded),
      cash_counted_ugx: Math.round(totals.counted),
      variance_ugx: totals.difference,
      status: totals.hasCounted ? (totals.difference === 0 ? 'balanced' : 'variance') : 'not-counted',
    })
  }

  for (const transaction of report.transactions) {
    const assignedTo = report.staff.find((person) => person.id === transaction.staffId)
    add({
      record_type: 'CASHLESS_PAYMENT',
      account: 'Cashless Clearing',
      attendant: assignedTo?.name ?? '',
      provider: transaction.provider,
      transaction_id: transaction.id,
      reference: transaction.reference,
      amount_ugx: amount(transaction.amount),
      status: transaction.status,
    })
  }

  const total = report.totals ?? shiftTotals(report)
  add({
    record_type: 'SHIFT_TOTAL',
    account: 'Shift Summary',
    description: 'Totals for this shift',
    amount_ugx: Math.round(total.sales),
    cash_demanded_ugx: Math.round(total.demanded),
    cash_counted_ugx: Math.round(total.counted),
    variance_ugx: Math.round(total.counted) - Math.round(total.demanded),
    status: shift.status,
  })
  return rows
}

export function serializeShiftReportCsv(report) {
  const rows = createShiftReportRows(report)
  return `\uFEFF${[COLUMNS, ...rows.map((row) => COLUMNS.map((column) => row[column] ?? ''))].map((row) => row.map(escapeCsv).join(',')).join('\r\n')}`
}

export function downloadShiftReportCsv(report) {
  const filename = `${report.station?.code ?? 'station'}-${report.shift?.date ?? report.date}-${report.shift?.name ?? report.name}`
    .toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '')
  const file = new Blob([serializeShiftReportCsv(report)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = `${filename}-report.csv`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return filename
}

function escapeCsv(value) {
  const text = value == null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

