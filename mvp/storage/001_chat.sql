CREATE TABLE IF NOT EXISTS schema_migrations(version integer PRIMARY KEY);
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY, token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id),
  title text NOT NULL DEFAULT '新的对话', use_materials boolean NOT NULL, allow_web boolean NOT NULL,
  legacy_import_id text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, legacy_import_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY, seq bigserial UNIQUE NOT NULL,
  conversation_id uuid NOT NULL REFERENCES conversations(id), role text NOT NULL CHECK(role IN ('user','assistant')),
  content text NOT NULL, client_message_id uuid, meta jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(conversation_id, client_message_id)
);
CREATE INDEX IF NOT EXISTS messages_conversation_seq ON messages(conversation_id, seq);
CREATE TABLE IF NOT EXISTS generations (
  id uuid PRIMARY KEY, conversation_id uuid NOT NULL REFERENCES conversations(id),
  user_message_id uuid NOT NULL REFERENCES messages(id), attempt integer NOT NULL,
  status text NOT NULL CHECK(status IN ('running','complete','failed','cancelled','interrupted')),
  assistant_message_id uuid REFERENCES messages(id), config_version text NOT NULL, model text NOT NULL,
  error_code text, created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
  UNIQUE(user_message_id, attempt)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_generation ON generations(conversation_id) WHERE status='running';
INSERT INTO schema_migrations(version) VALUES(1) ON CONFLICT DO NOTHING;
