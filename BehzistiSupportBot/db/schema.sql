-- BehzistiSupportBot durable storage (P0-07)
CREATE TABLE IF NOT EXISTS chat_sessions (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL,
  payload JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_updated
  ON chat_sessions (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_status
  ON chat_sessions (status);

CREATE TABLE IF NOT EXISTS audit_events (
  id UUID PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL,
  action TEXT NOT NULL,
  actor_id TEXT,
  actor_name TEXT,
  resource_type TEXT,
  resource_id TEXT,
  app_id TEXT,
  outcome TEXT NOT NULL,
  detail TEXT,
  meta JSONB
);

CREATE INDEX IF NOT EXISTS idx_audit_events_at
  ON audit_events (at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_events_action
  ON audit_events (action);

-- Phase 2 next sprint — Vector DB (pgvector). Not active until VECTOR_BACKEND=pgvector.
-- CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  chunk_text TEXT NOT NULL,
  app_ids TEXT[] NOT NULL DEFAULT ARRAY['*']::TEXT[],
  category_ids TEXT[] NULL,
  lifecycle_status TEXT NOT NULL DEFAULT 'published',
  owner_id TEXT NULL,
  -- Denormalized share keys for ACL push-down (user:/team:/role:/dept:/org:)
  share_keys TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  embedding_model TEXT NULL,
  -- embedding vector(N) added when extension + dims are fixed in cutover migration
  meta JSONB NOT NULL DEFAULT '{}'::JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_doc
  ON knowledge_chunks (doc_id);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_owner
  ON knowledge_chunks (owner_id);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_share_keys
  ON knowledge_chunks USING GIN (share_keys);
