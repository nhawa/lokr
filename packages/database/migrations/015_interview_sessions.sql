CREATE TABLE interview_sessions (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  application_id text NOT NULL REFERENCES applications(id),
  model text NOT NULL,
  result jsonb NOT NULL,
  answers jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT interview_sessions_result_check CHECK (jsonb_typeof(result) = 'object' AND octet_length(result::text) <= 131072),
  CONSTRAINT interview_sessions_answers_check CHECK (jsonb_typeof(answers) = 'array' AND octet_length(answers::text) <= 1048576)
);
CREATE INDEX interview_sessions_owner_created_idx ON interview_sessions(owner_id, created_at DESC, id DESC);
