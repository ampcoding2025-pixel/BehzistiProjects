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
