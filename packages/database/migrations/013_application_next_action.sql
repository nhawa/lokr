ALTER TABLE applications ADD COLUMN next_action_text text;
ALTER TABLE applications ADD COLUMN next_action_due_at timestamptz;
ALTER TABLE applications ADD CONSTRAINT applications_next_action_check CHECK (
  (next_action_text IS NULL AND next_action_due_at IS NULL) OR
  (next_action_text IS NOT NULL AND length(btrim(next_action_text)) BETWEEN 1 AND 1000)
);
