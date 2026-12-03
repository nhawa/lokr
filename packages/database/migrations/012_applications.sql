CREATE TABLE applications (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  job_id text NOT NULL REFERENCES jobs(id),
  resume_version_id text NOT NULL REFERENCES resume_versions(id),
  status text NOT NULL DEFAULT 'saved' CHECK (status IN ('saved', 'applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX applications_owner_updated_idx ON applications(owner_id, updated_at DESC);
CREATE TABLE application_events (
  id text PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id),
  type text NOT NULL,
  old_status text,
  new_status text,
  note text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT application_events_shape_check CHECK (
    (type = 'created' AND old_status IS NULL AND new_status IS NOT NULL AND new_status = 'saved' AND note IS NULL) OR
    (type = 'status_changed' AND old_status IS NOT NULL AND new_status IS NOT NULL AND old_status IN ('saved', 'applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn') AND new_status IN ('saved', 'applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn') AND note IS NULL) OR
    (type = 'note' AND old_status IS NULL AND new_status IS NULL AND note IS NOT NULL)
  )
);
CREATE INDEX application_events_application_created_idx ON application_events(application_id, created_at, id);
