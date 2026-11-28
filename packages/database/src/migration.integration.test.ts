import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { createDatabaseConnection } from './client';
import { applyMigrations } from './migration';

const testDatabaseUrl = process.env.LOKR_TEST_DATABASE_URL;
const isMarkedTestDatabase = (() => {
  try { return Boolean(testDatabaseUrl && new URL(testDatabaseUrl).pathname.includes('lokr_test')); } catch { return false; }
})();
const schema = `lokr_migration_test_${randomUUID().replaceAll('-', '')}`;
let first: ReturnType<typeof createDatabaseConnection> | undefined;
let second: ReturnType<typeof createDatabaseConnection> | undefined;
const quotedSchema = `"${schema}"`;

describe.skipIf(!isMarkedTestDatabase)('migration concurrency', () => {
  beforeAll(async () => {
    first = createDatabaseConnection(testDatabaseUrl!);
    second = createDatabaseConnection(testDatabaseUrl!);
    await first.sql.unsafe(`CREATE SCHEMA ${quotedSchema}`);
    await Promise.all([first.sql.unsafe(`SET search_path TO ${quotedSchema}, public`), second.sql.unsafe(`SET search_path TO ${quotedSchema}, public`)]);
  });

  afterAll(async () => {
    if (first) await first.sql.unsafe(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`);
    await Promise.all([first?.close(), second?.close()]);
  });

  it('serializes first-run migration bootstrap in an empty schema', async () => {
    await expect(Promise.all([applyMigrations(first!), applyMigrations(second!)])).resolves.toEqual([undefined, undefined]);
    const applied = await first!.sql<{ count: number }[]>`SELECT count(*)::int AS count FROM _lokr_migrations WHERE id = '001_resume_backend'`;
    const tables = await first!.sql<{ exists: string | null }[]>`SELECT to_regclass('resumes') AS exists`;
    expect(applied[0]?.count).toBe(1);
    expect(tables[0]?.exists).toBe('resumes');
  });
});
