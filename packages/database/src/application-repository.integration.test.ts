import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApplicationRepository } from './application-repository';
import { createDatabaseConnection, type DatabaseConnection } from './client';
import { applyMigrations } from './migration';

const url = process.env.LOKR_TEST_DATABASE_URL;
const isTestDatabase = (() => { try { return Boolean(url && new URL(url).pathname.includes('lokr_test')); } catch { return false; } })();
const schema = `lokr_applications_test_${randomUUID().replaceAll('-', '')}`;
let connection: DatabaseConnection;

function connectScoped() {
  const scopedUrl = new URL(url!);
  scopedUrl.searchParams.set('search_path', `${schema},public`);
  return createDatabaseConnection(scopedUrl.toString());
}

describe.skipIf(!isTestDatabase)('applications with PostgreSQL', () => {
  beforeAll(async () => {
    connection = createDatabaseConnection(url!);
    await connection.sql.unsafe(`CREATE SCHEMA "${schema}"`);
    await connection.close();
    connection = connectScoped();
    await applyMigrations(connection);
    await connection.sql`INSERT INTO jobs (id, owner_id, title, company_name, description, source_url) VALUES ('job-00000001', 'owner-a', 'Engineer', 'Example', 'Build things', 'https://example.com/jobs/engineer'), ('job-00000002', 'owner-b', 'Other', 'Other', '', '')`;
    await connection.sql`INSERT INTO resumes (id, owner_id, label) VALUES ('resume-000001', 'owner-a', 'Synthetic CV'), ('resume-000002', 'owner-b', 'Other CV')`;
    await connection.sql`INSERT INTO resume_versions (id, resume_id, version, extraction_status, review_status, revision) VALUES ('version-000001', 'resume-000001', 1, 'queued', 'not_ready', 'rev-00000001'), ('version-000002', 'resume-000002', 1, 'queued', 'not_ready', 'rev-00000002')`;
  });
  afterAll(async () => {
    if (connection) { await connection.sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await connection.close(); }
  });
  it('persists owned applications, history and archived job references', async () => {
    const repository = new ApplicationRepository(connection.db);
    const input = { jobId: 'job-00000001', resumeVersionId: 'version-000001' };
    expect(await repository.create('owner-a', 'application-bad1', { ...input, jobId: 'job-00000002' })).toBeNull();
    expect(await repository.create('owner-a', 'application-bad2', { ...input, resumeVersionId: 'version-000002' })).toBeNull();
    expect(await repository.create('owner-a', 'application-0001', input)).toMatchObject({ ...input, tailoredCv: null, status: 'saved', job: { title: 'Engineer', company: 'Example' }, resume: { label: 'Synthetic CV', version: 1 } });
    expect(await repository.list('owner-b')).toEqual([]);
    expect(await repository.get('owner-b', 'application-0001')).toBeNull();
    expect(await repository.update('owner-b', 'application-0001', { status: 'rejected' })).toBeNull();
    await repository.update('owner-a', 'application-0001', { status: 'applied', note: 'Sent application' });
    await repository.update('owner-a', 'application-0001', { status: 'applied' });
    await connection.sql`UPDATE jobs SET archived_at = now() WHERE id = 'job-00000001'`;
    const result = { criteria: [{ requirement: 'Build things', status: 'not_found', evidence: '' }] };
    const json = JSON.stringify(result);
    await connection.sql`
      INSERT INTO ai_match_tasks (id, owner_id, job_id, resume_id, resume_version_id, model, status, score, result, created_at, completed_at)
      VALUES
        ('match-older', 'owner-a', 'job-00000001', 'resume-000001', 'version-000001', 'synthetic', 'completed', 100, ${json}::jsonb, '2026-01-01T00:00Z', '2026-01-01T00:00Z'),
        ('match-current', 'owner-a', 'job-00000001', 'resume-000001', 'version-000001', 'synthetic', 'completed', 0, ${json}::jsonb, '2026-01-02T00:00Z', '2026-01-02T00:00Z'),
        ('match-other-version', 'owner-a', 'job-00000001', 'resume-000002', 'version-000002', 'synthetic', 'completed', 75, ${json}::jsonb, '2026-01-03T00:00Z', '2026-01-03T00:00Z'),
        ('match-other-job', 'owner-a', 'job-00000002', 'resume-000001', 'version-000001', 'synthetic', 'completed', 75, ${json}::jsonb, '2026-01-03T00:00Z', '2026-01-03T00:00Z'),
        ('match-other-owner', 'owner-b', 'job-00000001', 'resume-000001', 'version-000001', 'synthetic', 'completed', 75, ${json}::jsonb, '2026-01-03T00:00Z', '2026-01-03T00:00Z'),
        ('match-pending', 'owner-a', 'job-00000001', 'resume-000001', 'version-000001', 'synthetic', 'pending', NULL, NULL, '2026-01-03T00:00Z', NULL)`;
    expect(await repository.create('owner-a', 'application-bad3', input)).toBeNull();
    await connection.close();
    connection = connectScoped();
    const reopened = new ApplicationRepository(connection.db);
    const detail = await reopened.get('owner-a', 'application-0001');
    expect(detail?.job.description).toBe('Build things');
    expect(detail?.job.sourceUrl).toBe('https://example.com/jobs/engineer');
    expect(detail?.match).toEqual({ score: 0, result, completedAt: '2026-01-02T00:00:00.000Z' });
    expect(detail?.status).toBe('applied');
    expect(detail?.events.map(({ type, oldStatus, newStatus, note }) => ({ type, oldStatus, newStatus, note }))).toEqual([
      { type: 'created', oldStatus: null, newStatus: 'saved', note: null },
      { type: 'status_changed', oldStatus: 'saved', newStatus: 'applied', note: null },
      { type: 'note', oldStatus: null, newStatus: null, note: 'Sent application' },
    ]);
    expect((await reopened.list('owner-a')).map((item) => item.id)).toEqual(['application-0001']);
  });
  it('rolls back status and events together if an event cannot be inserted', async () => {
    const repository = new ApplicationRepository(connection.db);
    await connection.sql.unsafe(`CREATE FUNCTION "${schema}".reject_note() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.type = 'note' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$`);
    await connection.sql.unsafe(`CREATE TRIGGER reject_note BEFORE INSERT ON application_events FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_note()`);
    try {
      await expect(repository.update('owner-a', 'application-0001', { status: 'interview', note: 'will fail' })).rejects.toThrow();
      const detail = await repository.get('owner-a', 'application-0001');
      expect(detail?.status).toBe('applied');
      expect(detail?.events.map((event) => event.type)).toEqual(['created', 'status_changed', 'note']);
    } finally {
      await connection.sql`DROP TRIGGER reject_note ON application_events`;
    }
  });
  it('serializes concurrent status changes into a continuous history', async () => {
    const other = connectScoped();
    try {
      await Promise.all([
        new ApplicationRepository(connection.db).update('owner-a', 'application-0001', { status: 'screening' }),
        new ApplicationRepository(other.db).update('owner-a', 'application-0001', { status: 'interview' }),
      ]);
      const detail = await new ApplicationRepository(connection.db).get('owner-a', 'application-0001');
      const changes = detail!.events.filter((event) => event.type === 'status_changed');
      expect(changes).toHaveLength(3);
      expect(changes[1]?.oldStatus).toBe('applied');
      expect(changes[2]?.oldStatus).toBe(changes[1]?.newStatus);
      expect(detail?.status).toBe(changes[2]?.newStatus);
    } finally {
      await other.close();
    }
  });
  it('persists actions and returns only owned recent activity and ordered tasks', async () => {
    const repository = new ApplicationRepository(connection.db);
    await connection.sql`INSERT INTO jobs (id, owner_id, title, company_name) VALUES ('job-00000003', 'owner-a', 'Designer', 'Another')`;
    const second = { jobId: 'job-00000003', resumeVersionId: 'version-000001' };
    const foreign = { jobId: 'job-00000002', resumeVersionId: 'version-000002' };
    expect((await repository.get('owner-a', 'application-0001'))?.nextAction).toBeNull();
    await repository.create('owner-a', 'application-0002', second);
    await repository.create('owner-b', 'application-0003', foreign);
    await repository.update('owner-a', 'application-0001', { nextAction: { text: 'Undated', dueAt: null } });
    await repository.update('owner-a', 'application-0002', { nextAction: { text: 'Dated', dueAt: '2026-02-01T12:00:00Z' } });
    await repository.update('owner-b', 'application-0003', { nextAction: { text: 'Private', dueAt: '2026-01-01T00:00:00Z' }, note: 'Private event' });
    expect(await repository.update('owner-b', 'application-0001', { nextAction: null })).toBeNull();
    for (let index = 0; index < 12; index++) await repository.update('owner-a', 'application-0002', { note: `Event ${index}` });
    const result = await repository.dashboard('owner-a');
    expect(result.tasks).toEqual([
      { applicationId: 'application-0002', text: 'Dated', dueAt: '2026-02-01T12:00:00.000Z', job: { title: 'Designer', company: 'Another' } },
      { applicationId: 'application-0001', text: 'Undated', dueAt: null, job: { title: 'Engineer', company: 'Example' } },
    ]);
    expect(result.activity.map((event) => event.note)).toEqual(Array.from({ length: 10 }, (_, index) => `Event ${11 - index}`));
    expect(result.activity.every((event) => event.applicationId === 'application-0002')).toBe(true);
    expect((await repository.dashboard('owner-b')).tasks.map((task) => task.text)).toEqual(['Private']);
    await connection.close();
    connection = connectScoped();
    const reopened = new ApplicationRepository(connection.db);
    expect((await reopened.get('owner-a', 'application-0002'))?.nextAction).toEqual({ text: 'Dated', dueAt: '2026-02-01T12:00:00.000Z' });
    await reopened.update('owner-a', 'application-0002', { nextAction: { text: 'Revised', dueAt: null } });
    expect((await reopened.get('owner-a', 'application-0002'))?.nextAction).toEqual({ text: 'Revised', dueAt: null });
    await reopened.update('owner-a', 'application-0002', { nextAction: null });
    expect((await reopened.get('owner-a', 'application-0002'))?.nextAction).toBeNull();
    expect((await reopened.dashboard('owner-a')).tasks.map((task) => task.applicationId)).toEqual(['application-0001']);
  });
  it('captures the selected draft revision and keeps it after edits and deletion', async () => {
    const repository = new ApplicationRepository(connection.db);
    await connection.sql`INSERT INTO jobs (id, owner_id, title, company_name) VALUES ('snapshot-job', 'owner-a', 'Snapshot', 'Example'), ('other-job', 'owner-a', 'Other', 'Example')`;
    await connection.sql`INSERT INTO resume_versions (id, resume_id, version, extraction_status, review_status, revision) VALUES ('snapshot-version', 'resume-000001', 2, 'queued', 'not_ready', 'source-rev'), ('other-version', 'resume-000001', 3, 'queued', 'not_ready', 'other-rev')`;
    const blocks = [
      { text: 'Synthetic Person', evidence: null, structure: { sectionId: 'header', heading: 'Header', sectionKind: 'header', blockKind: 'paragraph' } },
      { text: 'Hidden', evidence: null, hidden: true, structure: { sectionId: 'work', heading: 'Experience', sectionKind: 'section', blockKind: 'paragraph' } },
      { text: 'Built a service', evidence: null, structure: { sectionId: 'work', heading: 'Experience', sectionKind: 'section', blockKind: 'paragraph' } },
      { text: 'Led a project', evidence: null, structure: { sectionId: 'work', heading: 'Experience', sectionKind: 'section', blockKind: 'paragraph' } },
    ];
    await connection.sql`INSERT INTO tailored_drafts (id, owner_id, job_id, resume_id, resume_version_id, source_revision, source_text, model, revision, blocks) VALUES
      ('snapshot-draft', 'owner-a', 'snapshot-job', 'resume-000001', 'snapshot-version', 'source-rev', 'Source', 'model', 'draft-rev', ${JSON.stringify(blocks)}::jsonb),
      ('foreign-draft', 'owner-b', 'snapshot-job', 'resume-000001', 'snapshot-version', 'source-rev', 'Private', 'model', 'draft-rev', ${JSON.stringify(blocks)}::jsonb)`;
    const input = { jobId: 'snapshot-job', resumeVersionId: 'snapshot-version', tailoredDraftId: 'snapshot-draft', tailoredDraftRevision: 'draft-rev' };
    for (const invalid of [
      { ...input, tailoredDraftId: 'missing' },
      { ...input, tailoredDraftId: 'foreign-draft' },
      { ...input, jobId: 'other-job' },
      { ...input, resumeVersionId: 'other-version' },
      { ...input, tailoredDraftRevision: 'stale' },
      { ...input, tailoredDraftRevision: undefined },
      { ...input, tailoredDraftId: undefined },
    ]) expect(await repository.create('owner-a', randomUUID(), invalid)).toBeNull();
    const snapshot = { draftId: 'snapshot-draft', revision: 'draft-rev', text: 'Synthetic Person\n\n## Experience\n\nBuilt a service\n\nLed a project', reviewedAt: null };
    expect(await repository.create('owner-a', 'application-snapshot', input)).toMatchObject({ tailoredCv: snapshot });
    expect(await repository.get('owner-b', 'application-snapshot')).toBeNull();
    await connection.sql`UPDATE tailored_drafts SET revision = 'new-rev', blocks = '[{"text":"Changed","evidence":null}]'::jsonb, reviewed_at = now() WHERE id = 'snapshot-draft'`;
    expect(await repository.create('owner-a', randomUUID(), input)).toBeNull();
    expect(await repository.create('owner-a', 'application-reviewed', { ...input, tailoredDraftRevision: 'new-rev' })).toMatchObject({ tailoredCv: { draftId: 'snapshot-draft', revision: 'new-rev', text: 'Changed', reviewedAt: expect.any(String) } });
    await connection.sql`UPDATE tailored_drafts SET revision = 'hidden-rev', blocks = '[{"text":"Hidden","evidence":null,"hidden":true}]'::jsonb WHERE id = 'snapshot-draft'`;
    expect(await repository.create('owner-a', randomUUID(), { ...input, tailoredDraftRevision: 'hidden-rev' })).toBeNull();
    await connection.sql`DELETE FROM tailored_drafts WHERE id = 'snapshot-draft'`;
    expect(await repository.get('owner-a', 'application-snapshot')).toMatchObject({ tailoredCv: snapshot });
    expect(await repository.getTailoredSnapshot('owner-a', 'application-snapshot')).toEqual(snapshot);
    expect(await repository.getTailoredSnapshot('owner-b', 'application-snapshot')).toBeNull();
    expect(await repository.getTailoredSnapshot('owner-a', 'missing')).toBeNull();
    expect(await repository.getTailoredSnapshot('owner-a', 'application-0001')).toBeNull();
    expect(await repository.getTailoredSnapshot('owner-a', 'application-reviewed')).toMatchObject({ text: 'Changed', reviewedAt: expect.any(String) });
    expect((await repository.list('owner-a')).find(item => item.id === 'application-snapshot')?.tailoredCv).toEqual({ draftId: snapshot.draftId, revision: snapshot.revision, reviewedAt: null });
  });
});
