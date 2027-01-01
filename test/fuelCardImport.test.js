import assert from 'node:assert/strict'
import test from 'node:test'
import { createInitialState } from '../shared/balancing.js'
import { parseFuelCardCsv } from '../src/services/fuelCardImport.js'

test('fuel-card template order amount,type,name maps sales and top-ups to attendants', () => {
  const state = createInitialState()
  const result = parseFuelCardCsv(
    'amount,type,name\r\n850000,sale,Sarah Namusoke\r\n300000,topup,sarah\r\n',
    state.staff,
  )
  assert.deepEqual(result.matched, [
    { staffId: 'sarah', category: 'sales', amount: 850000 },
    { staffId: 'sarah', category: 'topups', amount: 300000 },
  ])
  assert.deepEqual(result.unmatched, [])
  assert.equal(result.invalidCount, 0)
})

test('fuel-card parser supports legacy header names and reports unmatched staff', () => {
  const state = createInitialState()
  const result = parseFuelCardCsv(
    'employee,type,amount\nUnknown Person,sale,45000\nSarah Namusoke,top-up,12000\n',
    state.staff,
  )
  assert.deepEqual(result.unmatched, ['Unknown Person'])
  assert.deepEqual(result.matched, [
    { staffId: 'sarah', category: 'topups', amount: 12000 },
  ])
})
