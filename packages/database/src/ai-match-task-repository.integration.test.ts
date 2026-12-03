import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiMatchTaskRepository } from './ai-match-task-repository';
import { createDatabaseConnection, type DatabaseConnection } from './client';
import { applyMigrations } from './migration';

const url = process.env.LOKR_TEST_DATABASE_URL;
const isTestDatabase = (() => { try { return Boolean(url && new URL(url).pathname.includes('lokr_test')); } catch { return false; } })();
const schema = `lokr_match_test_${randomUUID().replaceAll('-', '')}`;
let connection: DatabaseConnection;
const input = { jobId: 'job-a', resumeId: 'resume-a', resumeVersionId: 'version-a', model: 'synthetic-model' };

describe.skipIf(!isTestDatabase)('AI match tasks with PostgreSQL', () => {
  beforeAll(async () => {
    connection = createDatabaseConnection(url!);
    await connection.sql.unsafe(`CREATE SCHEMA "${schema}"`);
    await connection.sql.unsafe(`SET search_path TO "${schema}", public`);
    await applyMigrations(connection);
    await connection.sql`INSERT INTO jobs (id, owner_id, title, company_name, description, archived_at) VALUES
      ('job-a', 'owner-a', 'Engineer', 'Example', 'Synthetic posting', NULL),
      ('job-b', 'owner-b', 'Other', 'Other', 'Private posting', NULL),
      ('job-archived', 'owner-a', 'Old', 'Example', '', now())`;
    await connection.sql`INSERT INTO resumes (id, owner_id, label, archived_at) VALUES
      ('resume-a', 'owner-a', 'Synthetic CV', NULL), ('resume-b', 'owner-b', 'Private', NULL),
      ('resume-archived', 'owner-a', 'Old', now())`;
    await connection.sql`INSERT INTO resume_versions (id, resume_id, version, parsed_text, edited_text, source, extraction_status, review_status, reviewed_at, revision) VALUES
      ('version-a', 'resume-a', 1, 'Original synthetic CV', 'Edited synthetic CV', 'owner_edit', 'ready', 'reviewed', now(), 'rev-a'),
      ('version-b', 'resume-b', 1, 'Private CV', NULL, 'parsed', 'ready', 'reviewed', now(), 'rev-b'),
      ('version-archived', 'resume-archived', 1, 'Old CV', NULL, 'parsed', 'ready', 'reviewed', now(), 'rev-c'),
      ('version-unreviewed', 'resume-a', 2, 'Unreviewed', NULL, 'parsed', 'ready', 'needs_review', NULL, 'rev-d'),
      ('version-queued', 'resume-a', 3, NULL, NULL, 'parsed', 'queued', 'not_ready', NULL, 'rev-e'),
      ('version-stale', 'resume-a', 4, 'Current parsed source', 'Stale edited copy', 'parsed', 'ready', 'reviewed', now(), 'rev-f')`;
  });
  afterAll(async () => {
    if (connection) { await connection.sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await connection.close(); }
  });

  it('validates ownership, matching version, archive and review state', async () => {
    const repo = new AiMatchTaskRepository(connection.db);
    for (const [id, overrides] of [
      ['foreign-job', { jobId: 'job-b' }], ['archived-job', { jobId: 'job-archived' }],
      ['foreign-resume', { resumeId: 'resume-b', resumeVersionId: 'version-b' }],
      ['archived-resume', { resumeId: 'resume-archived', resumeVersionId: 'version-archived' }],
      ['mismatch', { resumeVersionId: 'version-b' }], ['unreviewed', { resumeVersionId: 'version-unreviewed' }],
      ['queued', { resumeVersionId: 'version-queued' }],
    ] as const) expect(await repo.create('owner-a', id, { ...input, ...overrides })).toBeNull();
    expect(await repo.create('owner-a', 'task-a', input)).toMatchObject({ ...input, status: 'pending', jobTitle: 'Engineer', jobCompany: 'Example', resumeLabel: 'Synthetic CV', resumeVersion: 1, result: null });
    expect(await repo.getInput('owner-b', 'task-a')).toBeNull();
    expect(await repo.getInput('owner-a', 'task-a')).toEqual({ jobDescription: 'Synthetic posting', resumeText: 'Edited synthetic CV' });
    expect(await repo.create('owner-a', 'task-parsed', { ...input, resumeVersionId: 'version-stale' })).toMatchObject({ status: 'pending' });
    expect(await repo.getInput('owner-a', 'task-parsed')).toEqual({ jobDescription: 'Synthetic posting', resumeText: 'Current parsed source' });
  });

  it('stores only a bounded result and allows one owner-scoped terminal transition', async () => {
    const repo = new AiMatchTaskRepository(connection.db);
    expect(await repo.complete('owner-b', 'task-a', { score: 80, result: { summary: 'Synthetic result' } })).toBeNull();
    await expect(repo.complete('owner-a', 'task-a', { score: 80, result: { summary: 'x'.repeat(65536) } })).rejects.toThrow();
    const result = { summary: 'Synthetic result' };
    expect(await repo.complete('owner-a', 'task-a', { score: null, result })).toMatchObject({ status: 'completed', score: null, result, failureCode: null });
    expect(await repo.getInput('owner-a', 'task-a')).toBeNull();
    expect(await repo.fail('owner-a', 'task-a', 'timeout')).toBeNull();
    expect(await repo.complete('owner-a', 'task-a', { score: 90, result })).toBeNull();
    const [row] = await connection.sql`SELECT * FROM ai_match_tasks WHERE id = 'task-a'`;
    expect(JSON.stringify(row)).not.toContain('Synthetic posting');
    expect(JSON.stringify(row)).not.toContain('Edited synthetic CV');
    expect(await repo.list('owner-b')).toEqual([]);
    expect(await repo.delete('owner-b', 'task-a')).toBe(false);
    expect(await repo.delete('owner-a', 'task-a')).toBe(true);
    expect(await repo.delete('owner-a', 'task-a')).toBe(false);
  });

  it('records safe failures and limits history to the newest 50', async () => {
    const repo = new AiMatchTaskRepository(connection.db);
    await repo.create('owner-a', 'failed', input);
    expect(await repo.fail('owner-b', 'failed', 'timeout')).toBeNull();
    expect(await repo.fail('owner-a', 'failed', 'timeout')).toMatchObject({ status: 'failed', failureCode: 'timeout', result: null });
    await repo.create('owner-a', 'pending-stale', input);
    await connection.sql`UPDATE ai_match_tasks SET created_at = now() - interval '3 minutes' WHERE id = 'pending-stale'`;
    const reconciled = await repo.list('owner-a');
    expect(reconciled.find(task => task.id === 'pending-stale')).toMatchObject({ status: 'failed', failureCode: 'interrupted' });
    expect(await repo.complete('owner-a', 'pending-stale', { score: 100, result: { criteria: [] } })).toBeNull();
    expect(await repo.complete('owner-a', 'failed', { score: 50, result: {} })).toBeNull();
    await connection.sql`INSERT INTO ai_match_tasks (id, owner_id, job_id, resume_id, resume_version_id, model, created_at)
      SELECT 'history-' || n, 'owner-a', 'job-a', 'resume-a', 'version-a', 'model', now() + n * interval '1 second' FROM generate_series(1, 55) n`;
    const history = await repo.list('owner-a');
    expect(history).toHaveLength(50);
    expect(history[0]?.id).toBe('history-55');
    expect(history[49]?.id).toBe('history-6');
  });
});
