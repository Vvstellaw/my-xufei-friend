ALTER TABLE users ADD COLUMN IF NOT EXISTS memory_enabled boolean NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS memories (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id),
  source_message_id uuid NOT NULL REFERENCES messages(id), content text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','deleted')),
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,source_message_id)
);
CREATE INDEX IF NOT EXISTS memories_user_status ON memories(user_id,status);
INSERT INTO schema_migrations(version) VALUES(2) ON CONFLICT DO NOTHING;
