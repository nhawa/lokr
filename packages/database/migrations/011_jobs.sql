CREATE TABLE jobs (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  title text NOT NULL,
  company_name text NOT NULL,
  description text NOT NULL DEFAULT '',
  source_url text NOT NULL DEFAULT '',
  location text,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_owner_active_idx ON jobs (owner_id, updated_at DESC) WHERE archived_at IS NULL;
