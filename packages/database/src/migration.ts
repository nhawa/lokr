import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import type { DatabaseConnection } from './client.js';

const migrationId = '001_resume_backend';
const migrationPath = fileURLToPath(new URL('../migrations/001_resume_backend.sql', import.meta.url));

export async function applyMigrations(connection: DatabaseConnection): Promise<void> {
  await connection.sql.unsafe('CREATE TABLE IF NOT EXISTS _lokr_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const applied = await connection.sql<{ id: string }[]>`SELECT id FROM _lokr_migrations WHERE id = ${migrationId}`;
  if (applied.length > 0) return;

  const migration = await readFile(migrationPath, 'utf8');
  await connection.sql.begin(async (transaction) => {
    await transaction.unsafe(migration);
    await transaction.unsafe(`INSERT INTO _lokr_migrations (id) VALUES ('${migrationId}')`);
  });
}
