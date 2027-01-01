CREATE TABLE IF NOT EXISTS app_documents (
  document_key TEXT PRIMARY KEY,
  document_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS app_documents_updated_at_idx
  ON app_documents (updated_at DESC);
