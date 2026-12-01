-- Expand resume extraction jobs for a durable worker. Kept additive for staged rollout.
ALTER TABLE resume_versions DROP CONSTRAINT IF EXISTS resume_versions_extraction_state_value_check;
ALTER TABLE resume_versions ADD CONSTRAINT resume_versions_extraction_state_value_check
  CHECK (extraction_status IN ('queued','processing','ready','failed','cancelled'));
ALTER TABLE resume_versions DROP CONSTRAINT IF EXISTS resume_versions_extraction_failure_category_check;
ALTER TABLE resume_versions ADD CONSTRAINT resume_versions_extraction_failure_category_check
  CHECK (extraction_failure_category IS NULL OR extraction_failure_category IN ('unsupported_document', 'unreadable_document', 'processing_unavailable', 'transient_parser_failure'));
ALTER TABLE resume_versions DROP CONSTRAINT IF EXISTS resume_versions_extraction_status_check;
ALTER TABLE resume_versions ADD CONSTRAINT resume_versions_extraction_status_check CHECK (
  (extraction_status IN ('queued','processing','cancelled') AND parsed_text IS NULL AND edited_text IS NULL AND extraction_failure_category IS NULL) OR
  (extraction_status = 'failed' AND parsed_text IS NULL AND edited_text IS NULL AND extraction_failure_category IS NOT NULL) OR
  (extraction_status = 'ready' AND (parsed_text IS NOT NULL OR edited_text IS NOT NULL) AND extraction_failure_category IS NULL)
);
ALTER TABLE resume_extraction_jobs DROP CONSTRAINT IF EXISTS resume_extraction_jobs_status_check;
ALTER TABLE resume_extraction_jobs ADD CONSTRAINT resume_extraction_jobs_status_check
  CHECK (status IN ('queued','processing','ready','failed','cancelled'));
ALTER TABLE resume_extraction_jobs
  ADD COLUMN lease_token text NULL,
  ADD COLUMN lease_expires_at timestamptz NULL,
  ADD COLUMN next_attempt_at timestamptz NULL,
  ADD COLUMN cancelled_at timestamptz NULL,
  ADD COLUMN manual_retries integer NOT NULL DEFAULT 0 CHECK (manual_retries >= 0);
CREATE INDEX IF NOT EXISTS resume_jobs_claim_idx ON resume_extraction_jobs(status, next_attempt_at, created_at) WHERE status = 'queued';
