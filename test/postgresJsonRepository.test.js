import assert from 'node:assert/strict'
import test from 'node:test'
import { PostgresJsonRepository } from '../server/infrastructure/postgresJsonRepository.js'

test('PostgreSQL repository uses the configured document key for load and save', async () => {
  const calls = []
  const pool = {
    async query(sql, values) {
      calls.push({ sql: sql.replaceAll('\n', ' ').trim(), values })
      if (sql.includes('SELECT document_data')) return { rows: [{ document_data: { saved: true } }] }
      return { rows: [] }
    },
  }
  const repository = new PostgresJsonRepository({ key: 'station-state:kampala-north', pool })
  assert.deepEqual(await repository.load(), { saved: true })
  assert.deepEqual(await repository.save({ shift: 'open' }), { shift: 'open' })
  assert.equal(calls.some((call) => call.values?.includes('station-state:kampala-north')), true)
})
