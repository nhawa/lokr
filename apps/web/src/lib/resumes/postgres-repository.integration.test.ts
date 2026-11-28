import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseConnection } from '@lokr/database';
import { applyMigrations } from '@lokr/database/migration';

const testDatabaseUrl = process.env.LOKR_TEST_DATABASE_URL;
let connection: ReturnType<typeof createDatabaseConnection> | undefined;

// This suite is opt-in and receives configuration only through LOKR_TEST_DATABASE_URL.
describe.skipIf(!testDatabaseUrl)('PostgreSQL resume repository smoke test', () => {
  beforeAll(async () => {
    connection = createDatabaseConnection(testDatabaseUrl);
    await applyMigrations(connection);
  });

  afterAll(async () => {
    await connection?.close();
  });

  it('connects and exposes the migrated resumes table', async () => {
    const result = await connection!.sql<{ available: number }[]>`SELECT 1 AS available`;
    expect(result[0]?.available).toBe(1);

    const tables = await connection!.sql<{ exists: string | null }[]>`
      SELECT to_regclass('public.resumes') AS exists
    `;
    expect(tables[0]?.exists).toBe('resumes');
  });
});
