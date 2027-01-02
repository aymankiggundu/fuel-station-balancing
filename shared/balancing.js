export const DENOMINATIONS = [50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100]

export function amount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  const source = String(value ?? '').replaceAll(',', '').replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-').trim()
  if (!source) return 0
  const tokens = source.match(/\d+(?:\.\d+)?|[()+*/-]/g)
  if (!tokens || tokens.join('') !== source.replaceAll(' ', '')) return 0
  let position = 0
  const parsePrimary = () => {
    const token = tokens[position++]
    if (token === '+') return parsePrimary()
    if (token === '-') return -parsePrimary()
    if (token === '(') {
      const value = parseSum()
      if (tokens[position++] !== ')') throw new Error('Unclosed expression')
      return value
    }
    const parsed = Number(token)
    if (!Number.isFinite(parsed)) throw new Error('Invalid amount')
    return parsed
  }
  const parseProduct = () => {
    let value = parsePrimary()
    while (tokens[position] === '*' || tokens[position] === '/') {
      const operator = tokens[position++]
      const next = parsePrimary()
      value = operator === '*' ? value * next : next === 0 ? 0 : value / next
    }
    return value
  }
  const parseSum = () => {
    let value = parseProduct()
    while (tokens[position] === '+' || tokens[position] === '-') {
      const operator = tokens[position++]
      const next = parseProduct()
      value = operator === '+' ? value + next : value - next
    }
    return value
  }
  try {
    const result = parseSum()
    return position === tokens.length && Number.isFinite(result) ? result : 0
  } catch {
    return 0
  }
}

export function money(value) {
  const rounded = Math.round(value)
  return `UGX ${(Object.is(rounded, -0) ? 0 : rounded).toLocaleString('en-UG')}`
}

export function createInitialState() {
  return {
    station: { id: 'station-04', name: 'Kampala North', code: 'Station 04' },
    shift: { id: 'shift-initial', name: 'Evening shift', date: new Date().toISOString().slice(0, 10), status: 'open', startedAt: new Date().toISOString(), closedAt: null, managerCash: { denominations: Object.fromEntries(DENOMINATIONS.map((value) => [value, ''])), cashExpression: '' }, cardSales: '0', cardTopups: '0', cardAssignments: {} },
    staffArchive: [],
    staff: [
      { id: 'sarah', name: 'Sarah Namusoke', initials: 'SN', role: 'Attendant', drops: [{ id: 'drop-1', note: 'Safe drop · 14:30', amount: '320000' }], credits: [{ id: 'credit-1', company: 'CityLink Logistics', vehicle: 'UAQ 482K', product: 'AGO', litres: '18', price: '5480' }], expenses: [{ id: 'expense-1', note: 'Tea & water', amount: '12000' }], cashless: ['TXN-843921'], cardSales: '420000', cardTopups: '175000', denominations: Object.fromEntries(DENOMINATIONS.map((value) => [value, ''])), cashExpression: '' },
      { id: 'daniel', name: 'Daniel Okello', initials: 'DO', role: 'Attendant', drops: [], credits: [], expenses: [], cashless: [], cardSales: '0', cardTopups: '0', denominations: Object.fromEntries(DENOMINATIONS.map((value) => [value, ''])), cashExpression: '' },
      { id: 'grace', name: 'Grace Achieng', initials: 'GA', role: 'Attendant', drops: [], credits: [], expenses: [], cashless: [], cardSales: '0', cardTopups: '0', denominations: Object.fromEntries(DENOMINATIONS.map((value) => [value, ''])), cashExpression: '' },
    ],
    pumpGroups: [{ id: 'pump-01', label: 'Pump 01', staffId: 'sarah' }, { id: 'pump-02', label: 'Pump 02', staffId: 'sarah' }, { id: 'pump-03', label: 'Pump 03', staffId: 'daniel' }, { id: 'pump-04', label: 'Pump 04', staffId: 'grace' }],
    meterRows: [
      { id: 'pms-01', label: 'PMS 1', groupId: 'pump-01', product: 'PMS', opening: '18450.2', closing: '18642.7', price: '5600', staffId: 'sarah' },
      { id: 'ago-01', label: 'AGO 1', groupId: 'pump-01', product: 'AGO', opening: '9271.8', closing: '9388.4', price: '5480', staffId: 'sarah' },
      { id: 'pms-02', label: 'PMS 2', groupId: 'pump-02', product: 'PMS', opening: '12004.6', closing: '12128.1', price: '5600', staffId: 'sarah' },
      { id: 'pms-03', label: 'PMS 3', groupId: 'pump-03', product: 'PMS', opening: '20880', closing: '21004.5', price: '5600', staffId: 'daniel' },
      { id: 'ago-02', label: 'AGO 2', groupId: 'pump-04', product: 'AGO', opening: '14580', closing: '14642.3', price: '5480', staffId: 'grace' },
    ],
    transactions: [
      { id: 'TXN-843921', provider: 'AirtelPay', reference: '•• 3921', amount: '185000', status: 'assigned', staffId: 'sarah' },
      { id: 'TXN-843887', provider: 'MoMoPay', reference: '•• 3887', amount: '96000', status: 'available', staffId: '' },
      { id: 'TXN-843612', provider: 'Visa', reference: '•• 3612', amount: '74000', status: 'available', staffId: '' },
      { id: 'TXN-843506', provider: 'MoMoPay', reference: '•• 3506', amount: '125000', status: 'available', staffId: '' },
    ],
    history: [],
  }
}

export function staffTotals(staff, state) {
  const rows = state.meterRows.filter((row) => row.staffId === staff.id)
  const sales = rows.reduce((sum, row) => sum + Math.max(0, amount(row.closing) - amount(row.opening)) * amount(row.price), 0)
  const drops = staff.drops.reduce((sum, item) => sum + amount(item.amount), 0)
  const credits = staff.credits.reduce((sum, item) => sum + amount(item.litres) * amount(item.price), 0)
  const expenses = staff.expenses.reduce((sum, item) => sum + amount(item.amount), 0)
  const cashless = staff.cashless.reduce((sum, id) => sum + amount(state.transactions.find((transaction) => transaction.id === id)?.amount), 0)
  const fuelCardAdjustment = amount(staff.cardSales) - amount(staff.cardTopups)
  const demanded = sales + fuelCardAdjustment - cashless - credits - expenses
  const denominationCount = DENOMINATIONS.reduce((sum, denomination) => sum + denomination * amount(staff.denominations[denomination]), 0)
  const expressionCount = amount(staff.cashExpression)
  const counted = denominationCount + expressionCount
  const hasCounted = Boolean(staff.cashExpression.trim()) || DENOMINATIONS.some((denomination) => String(staff.denominations[denomination] ?? '').trim())
  return { sales, drops, credits, expenses, cashless, fuelCardAdjustment, demanded, counted, hasCounted, difference: Math.round(counted) - Math.round(demanded), nozzleCount: rows.length, pumpCount: new Set(rows.map((row) => row.groupId)).size }
}

export function managerCashTotal(state) {
  const managerCash = state.shift?.managerCash ?? { denominations: {}, cashExpression: '' }
  const denominationCount = DENOMINATIONS.reduce((sum, denomination) => sum + denomination * amount(managerCash.denominations?.[denomination]), 0)
  const expressionCount = amount(managerCash.cashExpression)
  const counted = denominationCount + expressionCount
  const hasCounted = Boolean(managerCash.cashExpression?.trim()) || DENOMINATIONS.some((denomination) => String(managerCash.denominations?.[denomination] ?? '').trim())
  return { denominationCount, expressionCount, counted, hasCounted }
}

export function shiftTotals(state) {
  const staff = state.staff.map((person) => ({ id: person.id, name: person.name, ...staffTotals(person, state) }))
  const managerCash = managerCashTotal(state)
  const attendantCounted = staff.reduce((sum, person) => sum + person.counted, 0)
  const shiftCardSales = state.shift && Object.prototype.hasOwnProperty.call(state.shift, 'cardSales')
    ? amount(state.shift.cardSales)
    : staff.reduce((sum, person) => sum + amount(person.cardSales), 0)
  const shiftCardTopups = state.shift && Object.prototype.hasOwnProperty.call(state.shift, 'cardTopups')
    ? amount(state.shift.cardTopups)
    : staff.reduce((sum, person) => sum + amount(person.cardTopups), 0)
  const cashless = staff.reduce((sum, person) => sum + person.cashless, 0)
  const credits = staff.reduce((sum, person) => sum + person.credits, 0)
  const expenses = staff.reduce((sum, person) => sum + person.expenses, 0)
  return {
    sales: state.meterRows.reduce((sum, row) => sum + Math.max(0, amount(row.closing) - amount(row.opening)) * amount(row.price), 0),
    cardSales: shiftCardSales,
    cardTopups: shiftCardTopups,
    cardAdjustment: shiftCardSales - shiftCardTopups,
    cashless,
    credits,
    expenses,
    demanded: state.meterRows.reduce((sum, row) => sum + Math.max(0, amount(row.closing) - amount(row.opening)) * amount(row.price), 0)
      + shiftCardSales - shiftCardTopups - cashless - credits - expenses,
    counted: managerCash.hasCounted ? managerCash.counted : attendantCounted,
    managerCash,
    attendantCounted,
    staff,
  }
}

export function clearShiftAdjustments(staff) {
  return staff.map((person) => ({
    ...person,
    drops: [],
    credits: [],
    expenses: [],
    cashless: [],
    cardSales: '0',
    cardTopups: '0',
    denominations: Object.fromEntries(DENOMINATIONS.map((value) => [value, ''])),
    cashExpression: '',
  }))
}
