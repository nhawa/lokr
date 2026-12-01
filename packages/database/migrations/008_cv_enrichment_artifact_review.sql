ALTER TABLE cv_enrichment_artifacts
  ADD COLUMN reviewed_at timestamptz NULL,
  ADD CONSTRAINT cv_enrichment_artifacts_review_lifecycle_check
    CHECK (
      (review_status = 'needs_review' AND reviewed_at IS NULL) OR
      (review_status = 'reviewed' AND reviewed_at IS NOT NULL)
    );
