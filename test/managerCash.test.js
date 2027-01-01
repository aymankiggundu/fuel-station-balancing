import assert from 'node:assert/strict'
import test from 'node:test'
import { createInitialState, managerCashTotal, staffTotals } from '../shared/balancing.js'

test('manager count adds denomination notes and arithmetic expression concurrently', () => {
  const state = createInitialState()
  state.shift.managerCash.denominations['50000'] = '2'
  state.shift.managerCash.denominations['1000'] = '4'
  state.shift.managerCash.cashExpression = '150000 + 2 * 5000'
  const result = managerCashTotal(state)
  assert.equal(result.denominationCount, 104000)
  assert.equal(result.expressionCount, 160000)
  assert.equal(result.counted, 264000)
  assert.equal(result.hasCounted, true)
})

test('attendant count adds denominations and expression instead of choosing one', () => {
  const state = createInitialState()
  const person = state.staff[0]
  person.denominations['10000'] = '2'
  person.cashExpression = '50000 + 1000'
  const result = staffTotals(person, state)
  assert.equal(result.counted, 71000)
  assert.equal(result.hasCounted, true)
})
