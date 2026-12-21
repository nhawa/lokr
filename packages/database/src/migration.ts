import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import type { DatabaseConnection } from './client.js';

type Migration = Readonly<{
  id: string;
  path: string;
  legacyTableNames?: readonly string[];
}>;

const migrations: readonly Migration[] = [
  {
    id: '001_resume_backend',
    path: fileURLToPath(new URL('../migrations/001_resume_backend.sql', import.meta.url)),
    legacyTableNames: ['resumes', 'resume_versions', 'resume_files', 'resume_extraction_jobs', 'resume_audit_events'],
  },
  {
    id: '002_resume_extraction_worker',
    path: fileURLToPath(new URL('../migrations/002_resume_extraction_worker.sql', import.meta.url)),
  },
  {
    id: '003_ai_connection_snapshots',
    path: fileURLToPath(new URL('../migrations/003_ai_connection_snapshots.sql', import.meta.url)),
  },
  {
    id: '004_remove_ai_connection_secrets',
    path: fileURLToPath(new URL('../migrations/004_remove_ai_connection_secrets.sql', import.meta.url)),
  },
  {
    id: '005_cv_enrichment_jobs',
    path: fileURLToPath(new URL('../migrations/005_cv_enrichment_jobs.sql', import.meta.url)),
  },
  {
    id: '006_cv_enrichment_job_leases',
    path: fileURLToPath(new URL('../migrations/006_cv_enrichment_job_leases.sql', import.meta.url)),
  },
  {
    id: '007_local_import_artifacts',
    path: fileURLToPath(new URL('../migrations/007_local_import_artifacts.sql', import.meta.url)),
  },
  {
    id: '008_cv_enrichment_artifact_review',
    path: fileURLToPath(new URL('../migrations/008_cv_enrichment_artifact_review.sql', import.meta.url)),
  },
  {
    id: '009_single_owner_auth',
    path: fileURLToPath(new URL('../migrations/009_single_owner_auth.sql', import.meta.url)),
  },
  {
    id: '010_parser_request_id',
    path: fileURLToPath(new URL('../migrations/010_parser_request_id.sql', import.meta.url)),
  },
  {
    id: '011_jobs',
    path: fileURLToPath(new URL('../migrations/011_jobs.sql', import.meta.url)),
  },
  {
    id: '012_applications',
    path: fileURLToPath(new URL('../migrations/012_applications.sql', import.meta.url)),
  },
  {
    id: '013_application_next_action',
    path: fileURLToPath(new URL('../migrations/013_application_next_action.sql', import.meta.url)),
  },
  {
    id: '014_ai_match_tasks',
    path: fileURLToPath(new URL('../migrations/014_ai_match_tasks.sql', import.meta.url)),
  },
  {
    id: '015_interview_sessions',
    path: fileURLToPath(new URL('../migrations/015_interview_sessions.sql', import.meta.url)),
  },
  {
    id: '016_tailored_drafts',
    path: fileURLToPath(new URL('../migrations/016_tailored_drafts.sql', import.meta.url)),
  },
  {
    id: '017_application_tailored_cv',
    path: fileURLToPath(new URL('../migrations/017_application_tailored_cv.sql', import.meta.url)),
  },
  {
    id: '018_tailored_cover_letter',
    path: fileURLToPath(new URL('../migrations/018_tailored_cover_letter.sql', import.meta.url)),
  },
  {
    id: '019_interview_session_run',
    path: fileURLToPath(new URL('../migrations/019_interview_session_run.sql', import.meta.url)),
  },
  {
    id: '020_browser_extension',
    path: fileURLToPath(new URL('../migrations/020_browser_extension.sql', import.meta.url)),
  },
];

// Reserved signed int32 pair for Lokr's database-migration transaction advisory lock.
const migrationLockNamespace = 1_817_243_642;
const migrationLockKey = 1;

export async function applyMigrations(connection: DatabaseConnection): Promise<void> {
  await connection.sql.begin(async (transaction) => {
    await transaction.unsafe(`SELECT pg_advisory_xact_lock(${migrationLockNamespace}, ${migrationLockKey})`);
    await transaction.unsafe('CREATE TABLE IF NOT EXISTS _lokr_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');

    for (const migration of migrations) {
      const applied = await transaction.unsafe(`SELECT id FROM _lokr_migrations WHERE id = '${migration.id}'`) as { id: string }[];
      if (applied.length > 0) continue;

      if (migration.legacyTableNames) {
        const tableNames = migration.legacyTableNames.map((tableName) => `'${tableName}'`).join(', ');
        const existingTables = await transaction.unsafe(`SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name IN (${tableNames})`) as { table_name: string }[];
        if (existingTables.length === migration.legacyTableNames.length) {
          await transaction.unsafe(`INSERT INTO _lokr_migrations (id) VALUES ('${migration.id}')`);
          continue;
        }
      }

      const sql = await readFile(migration.path, 'utf8');
      await transaction.unsafe(sql);
      await transaction.unsafe(`INSERT INTO _lokr_migrations (id) VALUES ('${migration.id}')`);
    }
  });
}
