-- BYOK API keys are browser-local only. Persist provider metadata, never secret material.
ALTER TABLE ai_connections DROP CONSTRAINT IF EXISTS ai_connections_secret_ref_check;
ALTER TABLE ai_connections DROP COLUMN IF EXISTS secret_ref;
ALTER TABLE ai_connections DROP COLUMN IF EXISTS has_secret;
