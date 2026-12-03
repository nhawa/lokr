import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabaseConnection, type DatabaseConnection } from './client';
import { JobRepository } from './job-repository';
import { applyMigrations } from './migration';

const url = process.env.LOKR_TEST_DATABASE_URL;
const isTestDatabase = (() => {
  try { return Boolean(url && new URL(url).pathname.includes('lokr_test')); } catch { return false; }
})();
const schema = `lokr_jobs_test_${randomUUID().replaceAll('-', '')}`;
let connection: DatabaseConnection;
describe.skipIf(!isTestDatabase)('jobs with PostgreSQL', () => {
  beforeAll(async () => {
    connection = createDatabaseConnection(url!);
    await connection.sql.unsafe(`CREATE SCHEMA "${schema}"`);
    await connection.sql.unsafe(`SET search_path TO "${schema}", public`);
    await applyMigrations(connection);
  });

  afterAll(async () => {
    if (connection) {
      await connection.sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await connection.close();
    }
  });

  it('persists across connections and isolates updates and archives by owner', async () => {
    const input = { title: 'Engineer', company: 'Example', description: 'Synthetic posting', sourceUrl: '' };
    const first = new JobRepository(connection.db);
    await first.create('owner-a', 'job-12345678', input);
    await connection.close();
    connection = createDatabaseConnection(url!);
    await connection.sql.unsafe(`SET search_path TO "${schema}", public`);
    const repository = new JobRepository(connection.db);
    expect(await repository.list('owner-a')).toEqual([{ id: 'job-12345678', ...input }]);
    expect(await repository.list('owner-b')).toEqual([]);
    expect(await repository.update('owner-b', 'job-12345678', { title: 'Changed' })).toBeNull();
    expect(await repository.archive('owner-b', 'job-12345678')).toBe(false);
    expect(await repository.update('owner-a', 'job-12345678', { title: 'Updated' })).toEqual({ id: 'job-12345678', ...input, title: 'Updated' });
    expect(await repository.archive('owner-a', 'job-12345678')).toBe(true);
    expect(await repository.list('owner-a')).toEqual([]);
    expect(await repository.update('owner-a', 'job-12345678', { title: 'Again' })).toBeNull();
    expect(await repository.archive('owner-a', 'job-12345678')).toBe(false);
    const rows = await connection.sql<{ archived: boolean }[]>`SELECT archived_at IS NOT NULL AS archived FROM jobs WHERE id = 'job-12345678'`;
    expect(rows).toEqual([{ archived: true }]);
  });
});
