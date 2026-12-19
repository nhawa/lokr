ALTER TABLE interview_sessions
  ADD COLUMN status text NOT NULL DEFAULT 'legacy',
  ADD COLUMN question_count integer,
  ADD COLUMN language text,
  ADD COLUMN cv_source text,
  ADD COLUMN answer_state jsonb,
  ADD COLUMN evaluations jsonb,
  ADD COLUMN completed_at timestamptz,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT interview_sessions_status_check CHECK (status IN ('legacy', 'in_progress', 'completed')),
  ADD CONSTRAINT interview_sessions_question_count_check CHECK (question_count IS NULL OR question_count BETWEEN 4 AND 12),
  ADD CONSTRAINT interview_sessions_language_check CHECK (language IS NULL OR language IN ('job', 'id', 'en')),
  ADD CONSTRAINT interview_sessions_cv_source_check CHECK (cv_source IS NULL OR cv_source IN ('tailored', 'source')),
  ADD CONSTRAINT interview_sessions_answer_state_check CHECK (answer_state IS NULL OR jsonb_typeof(answer_state) = 'array'),
  ADD CONSTRAINT interview_sessions_evaluations_check CHECK (evaluations IS NULL OR jsonb_typeof(evaluations) = 'array'),
  ADD CONSTRAINT interview_sessions_shape_check CHECK (
    (status = 'legacy' AND answer_state IS NULL AND evaluations IS NULL AND completed_at IS NULL)
    OR (status IN ('in_progress', 'completed') AND question_count IS NOT NULL AND language IS NOT NULL
        AND cv_source IS NOT NULL AND answer_state IS NOT NULL AND evaluations IS NOT NULL)
  );
CREATE INDEX interview_sessions_application_idx ON interview_sessions(owner_id, application_id, created_at DESC, id DESC);
