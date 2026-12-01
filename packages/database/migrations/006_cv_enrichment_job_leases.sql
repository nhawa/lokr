ALTER TABLE cv_enrichment_jobs
  ADD COLUMN locked_at timestamptz NULL,
  ADD COLUMN locked_by text NULL,
  ADD COLUMN lease_token text NULL,
  ADD COLUMN lease_expires_at timestamptz NULL,
  ADD COLUMN completed_at timestamptz NULL,
  ADD COLUMN failed_at timestamptz NULL,
  ADD COLUMN failure_category text NULL,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE cv_enrichment_jobs
  DROP CONSTRAINT IF EXISTS cv_enrichment_jobs_status_check,
  DROP CONSTRAINT IF EXISTS cv_enrichment_jobs_cancelled_at_check,
  ADD CONSTRAINT cv_enrichment_jobs_status_check
    CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
  ADD CONSTRAINT cv_enrichment_jobs_lifecycle_check
    CHECK (
      (status = 'pending' AND cancelled_at IS NULL AND completed_at IS NULL AND failed_at IS NULL AND failure_category IS NULL AND locked_at IS NULL AND locked_by IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL) OR
      (status = 'running' AND cancelled_at IS NULL AND completed_at IS NULL AND failed_at IS NULL AND failure_category IS NULL AND locked_at IS NOT NULL AND locked_by IS NOT NULL AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL) OR
      (status = 'completed' AND cancelled_at IS NULL AND completed_at IS NOT NULL AND failed_at IS NULL AND failure_category IS NULL AND locked_at IS NULL AND locked_by IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL) OR
      (status = 'failed' AND cancelled_at IS NULL AND completed_at IS NULL AND failed_at IS NOT NULL AND failure_category IS NOT NULL AND locked_at IS NULL AND locked_by IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL) OR
      (status = 'cancelled' AND cancelled_at IS NOT NULL AND completed_at IS NULL AND failed_at IS NULL AND failure_category IS NULL AND locked_at IS NULL AND locked_by IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL)
    );

CREATE INDEX cv_enrichment_jobs_pending_queue_idx
  ON cv_enrichment_jobs(created_at)
  WHERE status = 'pending';
