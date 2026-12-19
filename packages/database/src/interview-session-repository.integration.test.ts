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
const tips = { lookingFor: 'Real delivery experience', pointsToCover: ['Your role'], framework: 'STARR', industry: { metrics: [], tools: [], terminology: [] }, mistakes: ['Vague answers'], proTip: 'Quantify results' };
const runQuestion = { ...question, tips };
const evaluation = (score: number) => ({ score, strengths: ['Clear context'], improvements: ['Add a result'], missingPoints: score < 70 ? ['A measurable outcome'] : [], relevance: 'Directly relevant', relevanceScore: score, suggestedAnswer: 'Situation: [Describe the situation.]' });
// Runs need 4 to 12 questions (interview_sessions_question_count_check).
const runInput = (applicationId: string, count = 4) => ({ applicationId, model: 'synthetic', questionCount: count, language: 'job' as const, cvSource: 'source' as const, result: { questions: Array.from({ length: count }, () => runQuestion) } });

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
    await connection.sql`INSERT INTO applications (id, owner_id, job_id, resume_version_id, tailored_cv) VALUES
      ('app-tailored', 'owner-a', 'job-a', 'version-a', '{"draftId":"draft-a","revision":"rev-a","text":"Tailored text mentions Built services","reviewedAt":null}')`;
  });
  afterAll(async () => { if (connection) { await connection.sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await connection.close(); } });

  it('requires owned application, owned source data, and a reviewed CV', async () => {
    const repo = new InterviewSessionRepository(connection.db);
    for (const applicationId of ['app-b', 'app-unreviewed', 'app-foreign-job', 'app-foreign-cv', 'missing']) {
      expect(await repo.create('owner-a', randomUUID(), { ...input, applicationId })).toBeNull();
    }
    expect(await repo.create('owner-a', 'bad-job', { ...input, result: { questions: [{ ...question, jobEvidence: 'fabricated' }] } })).toBe('invalid_evidence');
    expect(await repo.create('owner-a', 'bad-cv', { ...input, result: { questions: [{ ...question, cvEvidence: 'Old text' }] } })).toBe('invalid_evidence');
    expect(await repo.create('owner-a', 'session-a', input)).toMatchObject({ applicationId: 'app-a', result: input.result, answers: [''], status: 'legacy', questionCount: null, language: null, cvSource: null, answerState: [], evaluations: [], completedAt: null });
    const [row] = await connection.sql`SELECT * FROM interview_sessions WHERE id = 'session-a'`;
    expect(JSON.stringify(row)).not.toContain('Requires TypeScript skills');
    expect(JSON.stringify(row)).not.toContain('Built services for clients');
  });
  it('isolates history and answer updates and deletes by owner', async () => {
    const repo = new InterviewSessionRepository(connection.db);
    expect(await repo.list('owner-b')).toEqual([]);
    expect(await repo.updateAnswers('owner-b', 'session-a', ['private'])).toBeNull();
    expect(await repo.updateAnswers('owner-a', 'session-a', ['one', 'two'])).toBe('invalid_answers');
    expect(await repo.updateAnswers('owner-a', 'session-a', ['Practice answer'])).toMatchObject({ answers: ['Practice answer'], status: 'legacy' });
    expect(await repo.list('owner-a')).toMatchObject([{ id: 'session-a', answers: ['Practice answer'] }]);
    expect(await repo.delete('owner-b', 'session-a')).toBe(false);
    expect(await repo.delete('owner-a', 'session-a')).toBe(true);
    expect(await repo.delete('owner-a', 'session-a')).toBe(false);
  });

  it('creates a run in progress and reads it back by owner', async () => {
    const repo = new InterviewSessionRepository(connection.db);
    const session = await repo.createRun('owner-a', 'run-a', runInput('app-a'));
    expect(session).toMatchObject({ id: 'run-a', status: 'in_progress', questionCount: 4, language: 'job', cvSource: 'source', answerState: ['draft', 'draft', 'draft', 'draft'], evaluations: [null, null, null, null], answers: ['', '', '', ''], completedAt: null });
    expect(await repo.get('owner-a', 'run-a')).toEqual(session);
    expect(await repo.get('owner-b', 'run-a')).toBeNull();
    expect(await repo.get('owner-a', 'missing')).toBeNull();
    expect(await repo.list('owner-a')).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'run-a', status: 'in_progress' })]));
  });
  it('uses the tailored snapshot text for evidence when requested and rejects a missing snapshot', async () => {
    const repo = new InterviewSessionRepository(connection.db);
    const tailored = { ...runInput('app-tailored'), cvSource: 'tailored' as const };
    expect(await repo.createRun('owner-a', 'run-tailored', tailored)).toMatchObject({ status: 'in_progress', cvSource: 'tailored' });
    // The quote exists only in the source CV, not in the tailored snapshot that was sent to the provider.
    expect(await repo.createRun('owner-a', 'run-wrong-text', { ...tailored, result: { questions: [{ ...runQuestion, cvEvidence: 'Built services for clients' }, runQuestion, runQuestion, runQuestion] } })).toBe('invalid_evidence');
    expect(await repo.createRun('owner-a', 'run-no-snapshot', { ...runInput('app-a'), cvSource: 'tailored' })).toBeNull();
    expect(await repo.createRun('owner-a', 'run-foreign', { ...runInput('app-b'), cvSource: 'tailored' })).toBeNull();
    expect(await repo.createRun('owner-a', 'run-count', { ...runInput('app-a'), questionCount: 5 })).toBe('invalid_evidence');
    expect(await repo.createRun('owner-a', 'run-bad-evidence', { ...runInput('app-a'), result: { questions: [runQuestion, { ...runQuestion, jobEvidence: 'fabricated' }, runQuestion, runQuestion] } })).toBe('invalid_evidence');
  });
  it('requires a submitted answer before evaluating and completes only when every question is evaluated', async () => {
    const repo = new InterviewSessionRepository(connection.db);
    expect(await repo.saveEvaluation('owner-a', 'run-a', 0, evaluation(80))).toBe('answer_not_submitted');
    // An empty draft is saved but does not count as submitted.
    expect(await repo.saveAnswer('owner-a', 'run-a', 0, '   ')).toMatchObject({ answerState: ['draft', 'draft', 'draft', 'draft'], answers: ['   ', '', '', ''] });
    expect(await repo.saveEvaluation('owner-a', 'run-a', 0, evaluation(80))).toBe('answer_not_submitted');
    const submitted = await repo.saveAnswer('owner-a', 'run-a', 0, 'I built services.');
    expect(submitted).toMatchObject({ status: 'in_progress', answerState: ['submitted', 'draft', 'draft', 'draft'], answers: ['I built services.', '', '', ''] });
    const first = await repo.saveEvaluation('owner-a', 'run-a', 0, evaluation(80));
    expect(first).toMatchObject({ status: 'in_progress', answerState: ['evaluated', 'draft', 'draft', 'draft'], evaluations: [evaluation(80), null, null, null], completedAt: null });
    // Only the latest evaluation is kept.
    expect(await repo.saveAnswer('owner-a', 'run-a', 0, 'I built services.')).toMatchObject({ answerState: ['submitted', 'draft', 'draft', 'draft'] });
    expect(await repo.saveEvaluation('owner-a', 'run-a', 0, evaluation(55))).toMatchObject({ answerState: ['evaluated', 'draft', 'draft', 'draft'], evaluations: [evaluation(55), null, null, null] });
    // Editing the answer after an evaluation clears it so the question must be evaluated again.
    expect(await repo.saveAnswer('owner-a', 'run-a', 0, 'A revised answer.')).toMatchObject({ answerState: ['submitted', 'draft', 'draft', 'draft'], evaluations: [null, null, null, null] });
    await repo.saveEvaluation('owner-a', 'run-a', 0, evaluation(81));
    await repo.saveAnswer('owner-a', 'run-a', 1, 'Second answer.');
    await repo.saveEvaluation('owner-a', 'run-a', 1, evaluation(62));
    // The session stays in progress until the last question is evaluated.
    expect(await repo.get('owner-a', 'run-a')).toMatchObject({ status: 'in_progress', answerState: ['evaluated', 'evaluated', 'draft', 'draft'] });
    await repo.saveAnswer('owner-a', 'run-a', 2, 'Third answer.');
    await repo.saveEvaluation('owner-a', 'run-a', 2, evaluation(70));
    await repo.saveAnswer('owner-a', 'run-a', 3, 'Fourth answer.');
    const completed = await repo.saveEvaluation('owner-a', 'run-a', 3, evaluation(62));
    expect(completed).toMatchObject({ status: 'completed', answerState: ['evaluated', 'evaluated', 'evaluated', 'evaluated'], evaluations: [evaluation(81), evaluation(62), evaluation(70), evaluation(62)] });
    expect(completed === null || completed === 'session_not_active' || completed === 'answer_not_submitted' || completed === 'invalid_index' ? null : completed.completedAt).toEqual(expect.any(String));
    expect((await repo.get('owner-a', 'run-a'))?.status).toBe('completed');
    // Completed sessions are read-only.
    expect(await repo.saveAnswer('owner-a', 'run-a', 0, 'Late edit')).toBe('session_not_active');
    expect(await repo.saveEvaluation('owner-a', 'run-a', 0, evaluation(90))).toBe('session_not_active');
    expect(await repo.updateAnswers('owner-a', 'run-a', ['x', 'y'])).toBe('session_not_active');
    expect(await repo.updateAnswers('owner-a', 'run-a', ['x', 'y', 'z', 'w'])).toBe('session_not_active');
  });
  it('rejects out-of-range indices and isolates run mutations by owner', async () => {
    const repo = new InterviewSessionRepository(connection.db);
    await repo.createRun('owner-a', 'run-open', runInput('app-a'));
    expect(await repo.saveAnswer('owner-a', 'run-open', 4, 'x')).toBe('invalid_index');
    expect(await repo.saveAnswer('owner-a', 'run-open', -1, 'x')).toBe('invalid_index');
    expect(await repo.saveEvaluation('owner-a', 'run-open', 12, evaluation(1))).toBe('invalid_index');
    expect(await repo.saveAnswer('owner-b', 'run-open', 0, 'private')).toBeNull();
    expect(await repo.saveEvaluation('owner-b', 'run-open', 0, evaluation(1))).toBeNull();
    expect(await repo.saveAnswer('owner-b', 'run-tailored', 0, 'private')).toBeNull();
    expect(await repo.saveEvaluation('owner-b', 'run-tailored', 0, evaluation(1))).toBeNull();
    expect(await repo.saveAnswer('owner-a', 'missing', 0, 'x')).toBeNull();
    expect(await repo.saveEvaluation('owner-a', 'missing', 0, evaluation(1))).toBeNull();
    expect(await repo.get('owner-b', 'run-open')).toBeNull();
    expect((await repo.get('owner-a', 'run-a'))?.answers).toEqual(['A revised answer.', 'Second answer.', 'Third answer.', 'Fourth answer.']);
    expect(await repo.delete('owner-b', 'run-a')).toBe(false);
    expect(await repo.delete('owner-a', 'run-a')).toBe(true);
  });
  it('leaves legacy practice sessions editable only through the legacy answer update', async () => {
    const repo = new InterviewSessionRepository(connection.db);
    await repo.create('owner-a', 'legacy-b', input);
    expect(await repo.list('owner-a')).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'legacy-b', status: 'legacy', answerState: [], evaluations: [] })]));
    expect(await repo.saveAnswer('owner-a', 'legacy-b', 0, 'x')).toBe('session_not_active');
    expect(await repo.saveEvaluation('owner-a', 'legacy-b', 0, evaluation(1))).toBe('session_not_active');
    expect(await repo.updateAnswers('owner-a', 'legacy-b', ['Still editable'])).toMatchObject({ status: 'legacy', answers: ['Still editable'] });
  });
});
