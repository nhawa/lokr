CREATE TABLE ai_match_tasks (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  job_id text NOT NULL REFERENCES jobs(id),
  resume_id text NOT NULL REFERENCES resumes(id),
  resume_version_id text NOT NULL REFERENCES resume_versions(id),
  model text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  score integer,
  result jsonb,
  failure_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  failed_at timestamptz,
  CONSTRAINT ai_match_tasks_result_check CHECK (result IS NULL OR (jsonb_typeof(result) = 'object' AND octet_length(result::text) <= 65536)),
  CONSTRAINT ai_match_tasks_score_check CHECK (score IS NULL OR score BETWEEN 0 AND 100),
  CONSTRAINT ai_match_tasks_state_check CHECK (
    (status = 'pending' AND score IS NULL AND result IS NULL AND failure_code IS NULL AND completed_at IS NULL AND failed_at IS NULL) OR
    (status = 'completed' AND result IS NOT NULL AND failure_code IS NULL AND completed_at IS NOT NULL AND failed_at IS NULL) OR
    (status = 'failed' AND score IS NULL AND result IS NULL AND failure_code IS NOT NULL AND failure_code IN ('provider_error', 'timeout', 'network_error', 'invalid_response', 'internal_error', 'interrupted') AND completed_at IS NULL AND failed_at IS NOT NULL)
  )
);
CREATE INDEX ai_match_tasks_owner_created_idx ON ai_match_tasks(owner_id, created_at DESC, id DESC);
