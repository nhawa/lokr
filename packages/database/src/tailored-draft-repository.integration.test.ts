import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDatabaseConnection, type DatabaseConnection } from './client';
import { applyMigrations } from './migration';
import { TailoredDraftRepository } from './tailored-draft-repository';

const url = process.env.LOKR_TEST_DATABASE_URL;
const isTestDatabase = (() => { try { return Boolean(url && new URL(url).pathname.includes('lokr_test')); } catch { return false; } })();
const schema = `lokr_tailor_test_${randomUUID().replaceAll('-', '')}`;
const writerName = `${schema}_writer`;
const readerName = `${schema}_reader`;
let writer: DatabaseConnection | undefined;
let reader: DatabaseConnection | undefined;
let drafts: TailoredDraftRepository;
let otherDrafts: TailoredDraftRepository;
const sourceText = 'Built services and ran safe deployments.';
const blocks = [
  { text: '# Experience\n\nBuilt client services', evidence: 'Built services' },
  { text: 'Coordinated deployments', evidence: 'ran safe deployments' },
  { text: 'Supported safe releases', evidence: 'safe deployments' },
  { text: 'Unverified suggestion', evidence: null },
];
const input = { jobId: 'job-a', resumeId: 'resume-a', resumeVersionId: 'version-a', sourceRevision: 'revision-a', model: 'synthetic-model', blocks };

async function saveDraft(id: string, overrides: Partial<typeof input> = {}) {
  const draft = await drafts.create('owner-a', id, { ...input, ...overrides });
  if (!draft || typeof draft === 'string') throw new Error(`Could not save synthetic draft: ${draft}`);
  return draft;
}

describe.skipIf(!isTestDatabase)('Tailored CVs with PostgreSQL', () => {
  beforeAll(async () => {
    const scoped = new URL(url!);
    scoped.searchParams.set('search_path', `${schema},public`);
    scoped.searchParams.set('statement_timeout', '4000');
    scoped.searchParams.set('application_name', writerName);
    writer = createDatabaseConnection(scoped.toString());
    scoped.searchParams.set('application_name', readerName);
    reader = createDatabaseConnection(scoped.toString());
    drafts = new TailoredDraftRepository(writer.db);
    otherDrafts = new TailoredDraftRepository(reader.db);
    await writer.sql.unsafe(`CREATE SCHEMA "${schema}"`);
    await applyMigrations(writer);
    await writer.sql`INSERT INTO jobs (id, owner_id, title, company_name, archived_at) VALUES
      ('job-a', 'owner-a', 'Engineer', 'Example', NULL), ('job-a2', 'owner-a', 'Developer', 'Example', NULL),
      ('job-b', 'owner-b', 'Other', 'Example', NULL), ('job-archived', 'owner-a', 'Old job', 'Example', now())`;
    await writer.sql`INSERT INTO resumes (id, owner_id, label, archived_at) VALUES
      ('resume-a', 'owner-a', 'Synthetic CV', NULL), ('resume-b', 'owner-b', 'Private CV', NULL),
      ('resume-archived', 'owner-a', 'Old CV', now())`;
    await writer.sql`INSERT INTO resume_versions (id, resume_id, version, parsed_text, edited_text, source, extraction_status, review_status, reviewed_at, revision) VALUES
      ('version-a', 'resume-a', 1, 'Original extracted text', ${sourceText}, 'owner_edit', 'ready', 'reviewed', now(), 'revision-a'),
      ('version-unreviewed', 'resume-a', 2, ${sourceText}, NULL, 'parsed', 'ready', 'needs_review', NULL, 'revision-unreviewed'),
      ('version-queued', 'resume-a', 3, NULL, NULL, 'parsed', 'queued', 'not_ready', NULL, 'revision-queued'),
      ('version-race', 'resume-a', 4, ${sourceText}, 'Ignored stale edit', 'parsed', 'ready', 'reviewed', now(), 'revision-race'),
      ('version-snapshot', 'resume-a', 5, ${sourceText}, 'Ignored stale edit', 'parsed', 'ready', 'reviewed', now(), 'revision-snapshot'),
      ('version-b', 'resume-b', 1, 'Private CV text', NULL, 'parsed', 'ready', 'reviewed', now(), 'revision-b'),
      ('version-archived', 'resume-archived', 1, ${sourceText}, NULL, 'parsed', 'ready', 'reviewed', now(), 'revision-archived')`;
    await reader.sql`SELECT 1`;
  });

  afterAll(async () => {
    await reader?.close();
    if (writer) {
      try { await writer.sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
      finally { await writer.close(); }
    }
  });

  it('requires an owned active job and matching current reviewed CV, and verifies exact source quotes', async () => {
    for (const overrides of [
      { jobId: 'job-b' }, { jobId: 'job-archived' }, { resumeVersionId: 'version-b' },
      { resumeId: 'resume-b', resumeVersionId: 'version-b', sourceRevision: 'revision-b' },
      { resumeId: 'resume-archived', resumeVersionId: 'version-archived', sourceRevision: 'revision-archived' },
    ]) expect(await drafts.create('owner-a', 'invalid', { ...input, ...overrides })).toBeNull();
    for (const overrides of [
      { sourceRevision: 'stale' }, { resumeVersionId: 'version-unreviewed', sourceRevision: 'revision-unreviewed' },
      { resumeVersionId: 'version-queued', sourceRevision: 'revision-queued' },
    ]) expect(await drafts.create('owner-a', 'invalid', { ...input, ...overrides })).toBe('conflict');
    for (const evidence of ['Original extracted text', 'built services', 'Invented certification']) {
      expect(await drafts.create('owner-a', 'invalid', { ...input, blocks: [{ text: 'Synthetic claim', evidence }] })).toBe('invalid_evidence');
    }
    expect(await drafts.get('owner-a', 'invalid')).toBeNull();
    expect(await saveDraft('draft-valid')).toMatchObject({ sourceText, sourceRevision: input.sourceRevision, reviewedAt: null, blocks });
  });

  it('persists comparison snapshots, scopes history to owner and job, and leaves the source unchanged', async () => {
    const before = await writer!.sql`SELECT * FROM resume_versions WHERE id = 'version-snapshot'`;
    const draft = await saveDraft('draft-snapshot', { jobId: 'job-a2', resumeVersionId: 'version-snapshot', sourceRevision: 'revision-snapshot' });
    expect(draft.sourceText).toBe(sourceText);
    const { sourceText: snapshot, ...summary } = draft;
    expect(await otherDrafts.list('owner-a', 'job-a2')).toEqual([summary]);
    expect(await otherDrafts.list('owner-b', 'job-a2')).toEqual([]);
    expect(await otherDrafts.list('owner-a', 'job-a')).not.toContainEqual(summary);
    expect(await otherDrafts.get('owner-b', draft.id)).toBeNull();
    expect(await otherDrafts.update('owner-b', draft.id, draft.revision, [{ text: 'Unauthorized edit' }])).toBeNull();
    expect(await otherDrafts.review('owner-b', draft.id, draft.revision)).toBeNull();
    expect(await otherDrafts.exportContent('owner-b', draft.id, draft.revision)).toBeNull();
    expect(await otherDrafts.delete('owner-b', draft.id)).toBe(false);
    expect(await writer!.sql`SELECT * FROM resume_versions WHERE id = 'version-snapshot'`).toEqual(before);
    await writer!.sql`UPDATE resume_versions SET parsed_text = 'New source text', revision = 'revision-new' WHERE id = 'version-snapshot'`;
    expect(await otherDrafts.get('owner-a', draft.id)).toMatchObject({ sourceText: snapshot, sourceRevision: 'revision-snapshot' });
    expect(await otherDrafts.delete('owner-a', draft.id)).toBe(true);
    expect(await otherDrafts.get('owner-a', draft.id)).toBeNull();
  });

  it('clears review and changed evidence on edit and exports only the exact reviewed revision', async () => {
    const draft = await saveDraft('draft-edited');
    expect(await drafts.exportContent('owner-a', draft.id, draft.revision)).toBe('conflict');
    const reviewed = await drafts.review('owner-a', draft.id, draft.revision);
    expect(reviewed).toMatchObject({ revision: draft.revision, reviewedAt: expect.any(String) });
    expect(await drafts.exportContent('owner-a', draft.id, draft.revision)).toEqual({ text: blocks.map(block => block.text).join('\n\n') });
    const edits = [{ text: blocks[0].text }, { text: blocks[2].text }, { text: 'Changed claim' }];
    const saved = await drafts.update('owner-a', draft.id, draft.revision, edits);
    if (!saved || typeof saved === 'string') throw new Error('Edit did not save');
    expect(saved.revision).not.toBe(draft.revision);
    expect(saved).toMatchObject({ reviewedAt: null, blocks: [blocks[0], { ...edits[1], evidence: null }, { ...edits[2], evidence: null }] });
    expect(await drafts.update('owner-a', draft.id, draft.revision, [{ text: 'Stale edit' }])).toBe('conflict');
    expect(await drafts.review('owner-a', draft.id, draft.revision)).toBe('conflict');
    expect(await drafts.exportContent('owner-a', draft.id, draft.revision)).toBe('conflict');
    expect(await drafts.exportContent('owner-a', draft.id, saved.revision)).toBe('conflict');
    await drafts.review('owner-a', draft.id, saved.revision);
    expect(await drafts.exportContent('owner-a', draft.id, draft.revision)).toBe('conflict');
    expect(await drafts.exportContent('owner-a', draft.id, saved.revision)).toEqual({ text: edits.map(block => block.text).join('\n\n') });
  });

  it('lets only one concurrent edit win a shared optimistic revision', async () => {
    const draft = await saveDraft('draft-edit-race');
    const [first, second] = await Promise.all([
      drafts.update('owner-a', draft.id, draft.revision, [{ text: 'First edit' }]),
      otherDrafts.update('owner-a', draft.id, draft.revision, [{ text: 'Second edit' }]),
    ]);
    expect(first === 'conflict' ? second : first).toMatchObject({ reviewedAt: null, blocks: [{ text: first === 'conflict' ? 'Second edit' : 'First edit', evidence: null }] });
    expect([first, second].filter(result => result === 'conflict')).toEqual(['conflict']);
    expect(await drafts.get('owner-a', draft.id)).toEqual(first === 'conflict' ? second : first);
  });

  it('waits for a source write and rejects the superseded revision before persisting', async () => {
    const creates: ReturnType<TailoredDraftRepository['create']>[] = [];
    try {
      await writer!.sql.begin(async tx => {
        await tx.unsafe(`UPDATE resume_versions SET parsed_text = 'Changed after consent', revision = 'revision-after-consent' WHERE id = 'version-race'`);
        creates.push(otherDrafts.create('owner-a', 'stale-create', { ...input, resumeVersionId: 'version-race', sourceRevision: 'revision-race' }));
        await vi.waitFor(async () => {
          const [state] = await tx.unsafe<{ blocked: boolean }[]>(`SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
          ) AS blocked`, [readerName]);
          expect(state?.blocked).toBe(true);
        });
      });
    } finally {
      await Promise.allSettled(creates);
    }
    expect(await creates[0]).toBe('conflict');
    expect(await drafts.get('owner-a', 'stale-create')).toBeNull();
  });
});
