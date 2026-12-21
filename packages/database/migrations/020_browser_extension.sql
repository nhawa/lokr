ALTER TABLE jobs
  ADD COLUMN normalized_source_url text,
  ADD COLUMN source_platform text,
  ADD COLUMN employment_type text,
  ADD COLUMN workplace_type text,
  ADD COLUMN salary_text text,
  ADD COLUMN experience_level text,
  ADD COLUMN posted_at timestamptz,
  ADD COLUMN company_website text,
  ADD COLUMN responsibilities jsonb,
  ADD COLUMN requirements jsonb,
  ADD COLUMN qualifications jsonb,
  ADD COLUMN benefits jsonb,
  ADD COLUMN imported_at timestamptz;

CREATE UNIQUE INDEX jobs_owner_source_url_unique
  ON jobs (owner_id, normalized_source_url)
  WHERE normalized_source_url IS NOT NULL AND archived_at IS NULL;

ALTER TABLE jobs
  ADD CONSTRAINT jobs_source_platform_check CHECK (source_platform IS NULL OR source_platform IN ('linkedin', 'jobstreet', 'indeed', 'glints', 'company_website', 'other')),
  ADD CONSTRAINT jobs_employment_type_check CHECK (employment_type IS NULL OR employment_type IN ('full_time', 'part_time', 'contract', 'internship', 'temporary', 'other')),
  ADD CONSTRAINT jobs_workplace_type_check CHECK (workplace_type IS NULL OR workplace_type IN ('remote', 'hybrid', 'on_site', 'unspecified')),
  ADD CONSTRAINT jobs_experience_level_check CHECK (experience_level IS NULL OR experience_level IN ('entry', 'mid', 'senior', 'lead', 'unspecified'));

CREATE TABLE extension_auth_codes (
  id text PRIMARY KEY,
  code_hash text NOT NULL UNIQUE,
  owner_id text NOT NULL REFERENCES auth_owner(owner_id) ON DELETE CASCADE,
  code_challenge text NOT NULL,
  state text NOT NULL,
  redirect_uri text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX extension_auth_codes_expires_at_idx ON extension_auth_codes (expires_at);

CREATE TABLE extension_refresh_tokens (
  id text PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  owner_id text NOT NULL REFERENCES auth_owner(owner_id) ON DELETE CASCADE,
  family_id text NOT NULL,
  replaced_by_hash text,
  revoked_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

CREATE TABLE extension_access_tokens (
  id text PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  owner_id text NOT NULL REFERENCES auth_owner(owner_id) ON DELETE CASCADE,
  family_id text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX extension_access_tokens_expires_at_idx ON extension_access_tokens (expires_at);
