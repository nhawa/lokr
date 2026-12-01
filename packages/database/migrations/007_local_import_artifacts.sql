-- Local-first CLI bridge persistence only. This migration does not execute a CLI.
ALTER TABLE cv_enrichment_jobs
  ADD COLUMN execution_mode text NOT NULL DEFAULT 'runner',
  ADD COLUMN local_import_nonce_hash text NULL,
  ADD COLUMN local_import_expires_at timestamptz NULL;

ALTER TABLE cv_enrichment_jobs
  DROP CONSTRAINT cv_enrichment_jobs_status_check,
  DROP CONSTRAINT cv_enrichment_jobs_lifecycle_check,
  DROP CONSTRAINT cv_enrichment_jobs_check,
  ADD CONSTRAINT cv_enrichment_jobs_execution_mode_check
    CHECK (execution_mode IN ('runner', 'local_import')),
  ADD CONSTRAINT cv_enrichment_jobs_local_import_check
    CHECK (
      (execution_mode = 'runner' AND local_import_nonce_hash IS NULL AND local_import_expires_at IS NULL) OR
      (execution_mode = 'local_import' AND local_import_nonce_hash IS NOT NULL AND local_import_expires_at IS NOT NULL) OR
      (execution_mode = 'local_import' AND status = 'imported' AND local_import_nonce_hash IS NULL AND local_import_expires_at IS NULL)
    ),
  ADD CONSTRAINT cv_enrichment_jobs_status_check
    CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled', 'imported')),
  ADD CONSTRAINT cv_enrichment_jobs_lifecycle_check
    CHECK (
      (status = 'pending' AND cancelled_at IS NULL AND completed_at IS NULL AND failed_at IS NULL AND failure_category IS NULL AND locked_at IS NULL AND locked_by IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL) OR
      (status = 'running' AND cancelled_at IS NULL AND completed_at IS NULL AND failed_at IS NULL AND failure_category IS NULL AND locked_at IS NOT NULL AND locked_by IS NOT NULL AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL) OR
      (status = 'completed' AND cancelled_at IS NULL AND completed_at IS NOT NULL AND failed_at IS NULL AND failure_category IS NULL AND locked_at IS NULL AND locked_by IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL) OR
      (status = 'failed' AND cancelled_at IS NULL AND completed_at IS NULL AND failed_at IS NOT NULL AND failure_category IS NOT NULL AND locked_at IS NULL AND locked_by IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL) OR
      (status = 'cancelled' AND cancelled_at IS NOT NULL AND completed_at IS NULL AND failed_at IS NULL AND failure_category IS NULL AND locked_at IS NULL AND locked_by IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL) OR
      (status = 'imported' AND cancelled_at IS NULL AND completed_at IS NOT NULL AND failed_at IS NULL AND failure_category IS NULL AND locked_at IS NULL AND locked_by IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL)
    );

CREATE INDEX cv_enrichment_jobs_local_import_expiry_idx
  ON cv_enrichment_jobs(local_import_expires_at)
  WHERE execution_mode = 'local_import' AND status = 'pending';

CREATE TABLE cv_enrichment_artifacts (
  id text PRIMARY KEY,
  job_id text NOT NULL UNIQUE REFERENCES cv_enrichment_jobs(id) ON DELETE CASCADE,
  owner_id text NOT NULL,
  resume_id text NOT NULL REFERENCES resumes(id) ON DELETE RESTRICT,
  resume_version_id text NOT NULL REFERENCES resume_versions(id) ON DELETE RESTRICT,
  resume_revision text NOT NULL,
  resume_text_hash text NOT NULL,
  provider text NOT NULL,
  model text NULL,
  cli_version text NULL,
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  output text NOT NULL,
  provenance text NOT NULL,
  review_status text NOT NULL DEFAULT 'needs_review' CHECK (review_status IN ('needs_review', 'reviewed')),
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX cv_enrichment_artifacts_owner_imported_idx
  ON cv_enrichment_artifacts(owner_id, imported_at DESC);
