-- Resume persistence schema. Run inside the application's migration transaction.
CREATE TABLE resumes (
  id text PRIMARY KEY, owner_id text NOT NULL, label text NOT NULL,
  kind text NOT NULL DEFAULT 'uploaded', tailored_from_resume_id text NULL,
  archived_at timestamptz NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE resume_versions (
  id text PRIMARY KEY, resume_id text NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
  version integer NOT NULL, parsed_text text NULL, edited_text text NULL,
  source text NOT NULL DEFAULT 'parsed' CHECK (source IN ('parsed','owner_edit')),
  extraction_status text NOT NULL CHECK (extraction_status IN ('queued','processing','ready','failed')),
  extraction_failure_category text NULL CHECK (extraction_failure_category IN ('unsupported_document','unreadable_document','processing_unavailable')),
  review_status text NOT NULL CHECK (review_status IN ('not_ready','needs_review','reviewed')),
  reviewed_at timestamptz NULL, revision text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (resume_id, version),
  CHECK ((extraction_status IN ('queued','processing') AND parsed_text IS NULL AND edited_text IS NULL AND extraction_failure_category IS NULL) OR
         (extraction_status = 'failed' AND parsed_text IS NULL AND edited_text IS NULL AND extraction_failure_category IS NOT NULL) OR
         (extraction_status = 'ready' AND (parsed_text IS NOT NULL OR edited_text IS NOT NULL) AND extraction_failure_category IS NULL)),
  CHECK ((review_status = 'reviewed' AND reviewed_at IS NOT NULL) OR (review_status IN ('not_ready','needs_review') AND reviewed_at IS NULL))
);
CREATE TABLE resume_files (
  id text PRIMARY KEY, version_id text NOT NULL UNIQUE REFERENCES resume_versions(id) ON DELETE CASCADE,
  filename text NOT NULL, mime_type text NOT NULL, checksum text NOT NULL, byte_size bigint NOT NULL CHECK (byte_size > 0), storage_key text NOT NULL UNIQUE, uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE resume_extraction_jobs (
  id text PRIMARY KEY, version_id text NOT NULL UNIQUE REFERENCES resume_versions(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('queued','processing','ready','failed')), attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0), locked_at timestamptz NULL, locked_by text NULL, failure_category text NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE resume_audit_events (
  id text PRIMARY KEY, resume_id text NOT NULL REFERENCES resumes(id) ON DELETE CASCADE, version_id text NULL REFERENCES resume_versions(id) ON DELETE SET NULL,
  owner_id text NOT NULL, event_type text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX resumes_owner_active_idx ON resumes(owner_id, updated_at DESC) WHERE archived_at IS NULL;
CREATE INDEX resume_versions_resume_version_idx ON resume_versions(resume_id, version DESC);
CREATE INDEX resume_jobs_queue_idx ON resume_extraction_jobs(status, created_at) WHERE status = 'queued';
