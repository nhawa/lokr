import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InterviewSessionRepository } from './interview-session-repository';
import { createDatabaseConnection, type DatabaseConnection } from './client';
import { applyMigrations } from './migration';

const url = process.env.LOKR_TEST_DATABASE_URL;
const isTestDatabase = (() => { try { return Boolean(url && new URL(url).pathname.includes('lokr_test')); } catch { return false; } })();
const schema = `lokr_interview_test_${randomUUID().replaceAll('-', '')}`;
let connection: DatabaseConnection;
const question = { question: 'Describe your work', rationale: 'Relevant work', talkingPoints: ['Explain'], answerStructure: 'Context and outcome', jobEvidence: 'TypeScript', cvEvidence: 'Built services' };
const input = { applicationId: 'app-a', model: 'synthetic', result: { questions: [question] } };

describe.skipIf(!isTestDatabase)('interview sessions with PostgreSQL', () => {
  beforeAll(async () => {
    connection = createDatabaseConnection(url!);
    await connection.sql.unsafe(`CREATE SCHEMA "${schema}"`);
    await connection.sql.unsafe(`SET search_path TO "${schema}", public`);
    await applyMigrations(connection);
    await connection.sql`INSERT INTO jobs (id, owner_id, title, company_name, description) VALUES ('job-a', 'owner-a', 'Engineer', 'Example', 'Requires TypeScript skills'), ('job-b', 'owner-b', 'Other', 'Example', 'Private job')`;
    await connection.sql`INSERT INTO resumes (id, owner_id, label) VALUES ('resume-a', 'owner-a', 'Synthetic'), ('resume-b', 'owner-b', 'Private')`;
    await connection.sql`INSERT INTO resume_versions (id, resume_id, version, parsed_text, edited_text, source, extraction_status, review_status, reviewed_at, revision) VALUES
      ('version-a', 'resume-a', 1, 'Old text', 'Built services for clients', 'owner_edit', 'ready', 'reviewed', now(), 'rev-a'),
      ('version-unreviewed', 'resume-a', 2, 'Built services', NULL, 'parsed', 'ready', 'needs_review', NULL, 'rev-b'),
      ('version-b', 'resume-b', 1, 'Private CV', NULL, 'parsed', 'ready', 'reviewed', now(), 'rev-c')`;
    await connection.sql`INSERT INTO applications (id, owner_id, job_id, resume_version_id) VALUES
      ('app-a', 'owner-a', 'job-a', 'version-a'), ('app-unreviewed', 'owner-a', 'job-a', 'version-unreviewed'),
      ('app-b', 'owner-b', 'job-b', 'version-b'), ('app-foreign-job', 'owner-a', 'job-b', 'version-a'),
      ('app-foreign-cv', 'owner-a', 'job-a', 'version-b')`;
  });
  afterAll(async () => { if (connection) { await connection.sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await connection.close(); } });

  it('requires owned application, owned source data, and a reviewed CV', async () => {
    const repo = new InterviewSessionRepository(connection.db);
    for (const applicationId of ['app-b', 'app-unreviewed', 'app-foreign-job', 'app-foreign-cv', 'missing']) {
      expect(await repo.create('owner-a', randomUUID(), { ...input, applicationId })).toBeNull();
    }
    expect(await repo.create('owner-a', 'bad-job', { ...input, result: { questions: [{ ...question, jobEvidence: 'fabricated' }] } })).toBe('invalid_evidence');
    expect(await repo.create('owner-a', 'bad-cv', { ...input, result: { questions: [{ ...question, cvEvidence: 'Old text' }] } })).toBe('invalid_evidence');
    expect(await repo.create('owner-a', 'session-a', input)).toMatchObject({ applicationId: 'app-a', result: input.result, answers: [''] });
    const [row] = await connection.sql`SELECT * FROM interview_sessions WHERE id = 'session-a'`;
    expect(JSON.stringify(row)).not.toContain('Requires TypeScript skills');
    expect(JSON.stringify(row)).not.toContain('Built services for clients');
  });
  it('isolates history and answer updates and deletes by owner', async () => {
    const repo = new InterviewSessionRepository(connection.db);
    expect(await repo.list('owner-b')).toEqual([]);
    expect(await repo.updateAnswers('owner-b', 'session-a', ['private'])).toBeNull();
    expect(await repo.updateAnswers('owner-a', 'session-a', ['one', 'two'])).toBe('invalid_answers');
    expect(await repo.updateAnswers('owner-a', 'session-a', ['Practice answer'])).toMatchObject({ answers: ['Practice answer'] });
    expect(await repo.list('owner-a')).toMatchObject([{ id: 'session-a', answers: ['Practice answer'] }]);
    expect(await repo.delete('owner-b', 'session-a')).toBe(false);
    expect(await repo.delete('owner-a', 'session-a')).toBe(true);
    expect(await repo.delete('owner-a', 'session-a')).toBe(false);
  });
});
