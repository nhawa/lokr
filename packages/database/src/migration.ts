import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import type { DatabaseConnection } from './client.js';

const migrationId = '001_resume_backend';
// Reserved signed int32 pair for Lokr's database-migration transaction advisory lock.
const migrationLockNamespace = 1_817_243_642;
const migrationLockKey = 1;
const migrationPath = fileURLToPath(new URL('../migrations/001_resume_backend.sql', import.meta.url));

export async function applyMigrations(connection: DatabaseConnection): Promise<void> {
  await connection.sql.begin(async (transaction) => {
    await transaction.unsafe(`SELECT pg_advisory_xact_lock(${migrationLockNamespace}, ${migrationLockKey})`);
    await transaction.unsafe('CREATE TABLE IF NOT EXISTS _lokr_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const applied = await transaction.unsafe(`SELECT id FROM _lokr_migrations WHERE id = '${migrationId}'`) as { id: string }[];
    if (applied.length > 0) return;

    const existingTables = await transaction.unsafe("SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name IN ('resumes', 'resume_versions', 'resume_files', 'resume_extraction_jobs', 'resume_audit_events')") as { table_name: string }[];
    if (existingTables.length === 5) {
      await transaction.unsafe(`INSERT INTO _lokr_migrations (id) VALUES ('${migrationId}')`);
      return;
    }

    const migration = await readFile(migrationPath, 'utf8');
    await transaction.unsafe(migration);
    await transaction.unsafe(`INSERT INTO _lokr_migrations (id) VALUES ('${migrationId}')`);
  });
}
