import 'dotenv/config'
import pg from 'pg'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const { Pool } = pg
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  host: process.env.PGHOST,
  port: process.env.PGPORT ? Number(process.env.PGPORT) : undefined,
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined,
})

try {
  const migration = await readFile(resolve('migrations/001_create_app_documents.sql'), 'utf8')
  await pool.query(migration)
  console.log('PostgreSQL migration complete.')
} catch (error) {
  console.error('PostgreSQL migration failed:', error.message)
  process.exitCode = 1
} finally {
  await pool.end()
}
