CREATE TABLE auth_owner (
  singleton integer PRIMARY KEY DEFAULT 1 CHECK (singleton = 1),
  owner_id text NOT NULL UNIQUE,
  password_salt text NOT NULL,
  password_hash text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_sessions (
  token_hash text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES auth_owner(owner_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_expires_at_idx ON auth_sessions(expires_at);
