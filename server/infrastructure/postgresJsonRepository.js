import pg from 'pg'

const { Pool } = pg

export class PostgresJsonRepository {
  constructor({ key, connectionString, pool }) {
    this.key = key
    this.pool = pool ?? new Pool({ connectionString })
  }

  async initialize(createInitialDocument) {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS app_documents (
        document_key TEXT PRIMARY KEY,
        document_data JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    const existing = await this.pool.query('SELECT document_data FROM app_documents WHERE document_key = $1', [this.key])
    if (existing.rows.length === 0) {
      await this.save(createInitialDocument())
    }
  }

  async load() {
    const result = await this.pool.query('SELECT document_data FROM app_documents WHERE document_key = $1', [this.key])
    if (result.rows.length === 0) throw new Error(`PostgreSQL document not found: ${this.key}`)
    return result.rows[0].document_data
  }

  async save(document) {
    await this.pool.query(`
      INSERT INTO app_documents (document_key, document_data, updated_at)
      VALUES ($1, $2::jsonb, NOW())
      ON CONFLICT (document_key)
      DO UPDATE SET document_data = EXCLUDED.document_data, updated_at = NOW()
    `, [this.key, JSON.stringify(document)])
    return document
  }
}
