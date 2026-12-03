CREATE TABLE tailored_drafts (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  job_id text NOT NULL REFERENCES jobs(id),
  resume_id text NOT NULL REFERENCES resumes(id),
  resume_version_id text NOT NULL REFERENCES resume_versions(id),
  source_revision text NOT NULL,
  source_text text NOT NULL,
  model text NOT NULL,
  revision text NOT NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  blocks jsonb NOT NULL,
  CONSTRAINT tailored_drafts_blocks_check CHECK (
    CASE WHEN jsonb_typeof(blocks) = 'array' THEN jsonb_array_length(blocks) BETWEEN 1 AND 50 ELSE false END
  )
);
CREATE INDEX tailored_drafts_owner_job_created_idx ON tailored_drafts(owner_id, job_id, created_at DESC, id DESC);
