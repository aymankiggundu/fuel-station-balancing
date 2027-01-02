import { amount } from '../../shared/balancing.js'

export function parseFuelCardCsv(text, staff, appUsers = [], cardAssignments = {}) {
  const lines = String(text).replace(/^\uFEFF/, '').trim().split(/\r?\n/)
  if (lines.length < 2) return { matched: [], unmatched: [], invalidCount: 0, validSales: 0, validTopups: 0 }
  const headers = parseCsvLine(lines.shift()).map((value) => normalizeHeader(value))
  const field = (row, aliases) => row[headers.findIndex((header) => aliases.includes(header))] ?? ''
  const entries = lines.map((line) => {
    const row = parseCsvLine(line)
    return {
      name: field(row, ['name', 'employee', 'attendant']).trim(),
      type: field(row, ['type', 'transaction', 'sale_or_topup']).trim().toLowerCase(),
      amount: field(row, ['amount', 'value']).trim(),
    }
  })
  const matched = []
  const unmatched = []
  let invalidCount = 0
  let validSales = 0
  let validTopups = 0

  for (const entry of entries) {
    if (!entry.name || !entry.type || amount(entry.amount) <= 0) {
      invalidCount += 1
      continue
    }
    const person = staff.find((candidate) => candidate.name.toLowerCase() === entry.name.toLowerCase() || candidate.id.toLowerCase() === entry.name.toLowerCase())
      ?? (() => {
        const appUser = appUsers.find((candidate) => candidate.name.toLowerCase() === entry.name.toLowerCase() || candidate.email.toLowerCase() === entry.name.toLowerCase() || candidate.id.toLowerCase() === entry.name.toLowerCase())
        const staffId = appUser ? cardAssignments[appUser.id] : ''
        return staff.find((candidate) => candidate.id === staffId)
      })()
    if (!person) {
      unmatched.push(entry.name)
      continue
    }
    if (entry.type.includes('sale')) {
      matched.push({ staffId: person.id, category: 'sales', amount: amount(entry.amount) })
      validSales += amount(entry.amount)
    } else if (entry.type.includes('top')) {
      matched.push({ staffId: person.id, category: 'topups', amount: amount(entry.amount) })
      validTopups += amount(entry.amount)
    } else {
      invalidCount += 1
    }
  }
  return { matched, unmatched: [...new Set(unmatched)], invalidCount, validSales, validTopups }
}

function normalizeHeader(value) {
  return value.trim().replaceAll(' ', '_').toLowerCase()
}

function parseCsvLine(line) {
  const fields = []
  let value = ''
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]
    if (character === '"' && quoted && line[index + 1] === '"') {
      value += '"'
      index += 1
    } else if (character === '"') {
      quoted = !quoted
    } else if (character === ',' && !quoted) {
      fields.push(value)
      value = ''
    } else {
      value += character
    }
  }
  fields.push(value)
  return fields
}
