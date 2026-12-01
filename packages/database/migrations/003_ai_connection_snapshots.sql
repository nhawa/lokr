-- Provider-neutral BYOK connection metadata. Secret material is referenced only and never stored here.
CREATE TABLE ai_connections (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  kind text NOT NULL CHECK (kind = 'api'),
  provider text NOT NULL,
  model text NULL,
  has_secret integer NOT NULL DEFAULT 0 CHECK (has_secret IN (0, 1)),
  secret_ref text NULL,
  is_default integer NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  last_tested_at timestamptz NULL,
  last_test_status text NULL CHECK (last_test_status IN ('succeeded', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (has_secret = 0 AND secret_ref IS NULL) OR
    (has_secret = 1 AND secret_ref IS NOT NULL)
  )
);
CREATE INDEX ai_connections_owner_updated_idx ON ai_connections(owner_id, updated_at DESC);
CREATE UNIQUE INDEX ai_connections_owner_default_unique ON ai_connections(owner_id) WHERE is_default = 1;
