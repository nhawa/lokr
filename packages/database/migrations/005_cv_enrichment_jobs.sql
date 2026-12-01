-- User-triggered CV enrichment work. This only records a source snapshot; no CLI work is invoked here.
CREATE TABLE cv_enrichment_jobs (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  resume_id text NOT NULL REFERENCES resumes(id) ON DELETE RESTRICT,
  resume_version_id text NOT NULL REFERENCES resume_versions(id) ON DELETE RESTRICT,
  resume_revision text NOT NULL,
  resume_text_hash text NOT NULL,
  consent_provider text NOT NULL CHECK (consent_provider = 'openai'),
  consent_data_leaves_machine integer NOT NULL CHECK (consent_data_leaves_machine = 1),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'cancelled')),
  cancelled_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status = 'pending' AND cancelled_at IS NULL) OR
    (status = 'cancelled' AND cancelled_at IS NOT NULL)
  )
);
CREATE INDEX cv_enrichment_jobs_owner_status_created_idx
  ON cv_enrichment_jobs(owner_id, status, created_at DESC);
CREATE INDEX cv_enrichment_jobs_version_idx ON cv_enrichment_jobs(resume_version_id);
