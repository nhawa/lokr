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

  it('persists cover letters independently of review and restricts them to the draft owner', async () => {
    const draft = await saveDraft('draft-cover-letter');
    expect(await drafts.getCoverLetter('owner-a', draft.id)).toEqual({ text: null });
    expect(await drafts.list('owner-a', 'job-a')).toContainEqual(expect.objectContaining({ id: draft.id, hasCoverLetter: false }));
    expect(await drafts.getCoverLetter('owner-b', draft.id)).toBeNull();
    expect(await drafts.saveCoverLetter('owner-b', draft.id, 'Not allowed')).toBeNull();
    const reviewed = await drafts.review('owner-a', draft.id, draft.revision);
    expect(reviewed).toMatchObject({ revision: draft.revision, reviewedAt: expect.any(String) });
    expect(await drafts.saveCoverLetter('owner-a', draft.id, 'First letter')).toEqual({ text: 'First letter' });
    expect(await otherDrafts.getCoverLetter('owner-a', draft.id)).toEqual({ text: 'First letter' });
    const listed = (await drafts.list('owner-a', 'job-a')).find(item => item.id === draft.id);
    expect(listed).toMatchObject({ id: draft.id, hasCoverLetter: true });
    expect(listed).not.toHaveProperty('coverLetter');
    expect(listed).not.toHaveProperty('sourceText');
    expect(await drafts.list('owner-b', 'job-a')).toEqual([]);
    expect(await drafts.saveCoverLetter('owner-a', draft.id, 'Revised letter')).toEqual({ text: 'Revised letter' });
    expect(await drafts.get('owner-a', draft.id)).toEqual(reviewed);
    expect(await drafts.get('owner-a', draft.id)).not.toHaveProperty('hasCoverLetter');
    await drafts.update('owner-a', draft.id, draft.revision, [{ text: 'Updated draft' }]);
    expect(await drafts.getCoverLetter('owner-a', draft.id)).toEqual({ text: 'Revised letter' });
    expect(await drafts.delete('owner-a', draft.id)).toBe(true);
    expect(await drafts.getCoverLetter('owner-a', draft.id)).toBeNull();
    expect(await drafts.saveCoverLetter('owner-a', draft.id, 'Deleted')).toBeNull();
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

  it('lists only owned jobs with owned drafts, including archived jobs', async () => {
    await saveDraft('catalog-archived', { jobId: 'job-a2' });
    await writer!.sql`UPDATE jobs SET archived_at = now() WHERE id = 'job-a2'`;
    const catalog = await drafts.listStudioJobs('owner-a');
    expect(catalog).toEqual([
      { id: 'job-a2', title: 'Developer', company: 'Example', description: '', archived: true },
      { id: 'job-a', title: 'Engineer', company: 'Example', description: '', archived: false },
    ]);
    expect(await drafts.listStudioJobs('owner-b')).toEqual([]);
    await writer!.sql`UPDATE jobs SET archived_at = NULL WHERE id = 'job-a2'`;
    await drafts.delete('owner-a', 'catalog-archived');
  });

  it('persists comparison snapshots, scopes history to owner and job, and leaves the source unchanged', async () => {
    const before = await writer!.sql`SELECT * FROM resume_versions WHERE id = 'version-snapshot'`;
    const draft = await saveDraft('draft-snapshot', { jobId: 'job-a2', resumeVersionId: 'version-snapshot', sourceRevision: 'revision-snapshot' });
    expect(draft.sourceText).toBe(sourceText);
    const { sourceText: snapshot, ...summary } = draft;
    expect(await otherDrafts.list('owner-a', 'job-a2')).toEqual([{ ...summary, hasCoverLetter: false }]);
    expect(await otherDrafts.list('owner-b', 'job-a2')).toEqual([]);
    expect(await otherDrafts.list('owner-a', 'job-a')).not.toContainEqual(expect.objectContaining({ id: draft.id }));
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
    expect(saved).toMatchObject({ reviewedAt: null, blocks: [blocks[0], blocks[2], { ...edits[2], evidence: null }] });
    expect(await drafts.update('owner-a', draft.id, draft.revision, [{ text: 'Stale edit' }])).toBe('conflict');
    expect(await drafts.review('owner-a', draft.id, draft.revision)).toBe('conflict');
    expect(await drafts.exportContent('owner-a', draft.id, draft.revision)).toBe('conflict');
    expect(await drafts.exportContent('owner-a', draft.id, saved.revision)).toBe('conflict');
    await drafts.review('owner-a', draft.id, saved.revision);
    expect(await drafts.exportContent('owner-a', draft.id, draft.revision)).toBe('conflict');
    expect(await drafts.exportContent('owner-a', draft.id, saved.revision)).toEqual({ text: edits.map(block => block.text).join('\n\n') });
  });

  it('preserves structured metadata and validated evidence only for unchanged edits and exports headings once', async () => {
    const structure = { sectionId: 'experience', heading: 'Experience', sectionKind: 'experience', blockKind: 'experience' } as const;
    const header = { sectionId: 'header', heading: 'Ignored', sectionKind: 'header', blockKind: 'paragraph' } as const;
    const structuredBlocks = [
      { text: 'Synthetic Name', evidence: null, structure: header },
      { text: 'Engineer\n- Built services', evidence: 'Built services', structure: { ...structure, itemEvidence: ['Built services', null] } },
      { text: 'Second role\n- Safe deployments', evidence: 'safe deployments', structure },
      { text: 'Legacy paragraph', evidence: null },
    ];
    expect(await drafts.create('owner-a', 'draft-invalid-item', { ...input, blocks: [
      { ...structuredBlocks[1], structure: { ...structure, itemEvidence: ['Invented certification'] } },
    ] })).toBe('invalid_evidence');
    const draft = await saveDraft('draft-structured', { blocks: structuredBlocks });
    expect(await otherDrafts.get('owner-a', draft.id)).toMatchObject({ blocks: structuredBlocks });
    await drafts.review('owner-a', draft.id, draft.revision);
    expect(await drafts.exportContent('owner-a', draft.id, draft.revision)).toEqual({
      text: 'Synthetic Name\n\n## Experience\n\nEngineer\n- Built services\n\nSecond role\n- Safe deployments\n\nLegacy paragraph',
    });
    const edits = [
      { text: structuredBlocks[0].text, structure: header },
      { text: structuredBlocks[1].text, structure },
      { text: structuredBlocks[2].text, structure: { ...structure, heading: 'Employment' } },
      { text: structuredBlocks[3].text },
    ];
    const saved = await drafts.update('owner-a', draft.id, draft.revision, edits);
    if (!saved || typeof saved === 'string') throw new Error('Structured edit did not save');
    expect(saved.reviewedAt).toBeNull();
    expect(saved.blocks).toEqual([structuredBlocks[0], structuredBlocks[1], { ...edits[2], evidence: null }, structuredBlocks[3]]);
    const changed = await drafts.update('owner-a', draft.id, saved.revision, [
      edits[0], { ...edits[1], text: 'Changed engineer' }, edits[2], edits[3],
    ]);
    if (!changed || typeof changed === 'string') throw new Error('Changed edit did not save');
    expect(changed.blocks[1]).toEqual({ text: 'Changed engineer', structure, evidence: null });
  });

  it('persists reversible visibility, retains evidence, and exports only visible reviewed blocks', async () => {
    const structure = { sectionId: 'experience', heading: 'Experience', sectionKind: 'experience', blockKind: 'experience' } as const;
    const original = [
      { text: 'Engineer\n- Built services', evidence: 'Built services', structure: { ...structure, itemEvidence: ['Built services'] } },
      { text: 'Safe deployments', evidence: 'safe deployments', structure },
    ];
    const draft = await saveDraft('draft-visibility', { blocks: original });
    await drafts.review('owner-a', draft.id, draft.revision);
    const hidden = await drafts.update('owner-a', draft.id, draft.revision, [
      { text: original[0].text, structure, hidden: true }, { text: original[1].text, structure },
    ]);
    if (!hidden || typeof hidden === 'string') throw new Error('Visibility edit did not save');
    expect(hidden.reviewedAt).toBeNull();
    expect(hidden.blocks).toEqual([{ ...original[0], hidden: true }, original[1]]);
    expect(await otherDrafts.get('owner-a', draft.id)).toEqual(hidden);
    expect(await drafts.exportContent('owner-a', draft.id, hidden.revision)).toBe('conflict');
    await drafts.review('owner-a', draft.id, hidden.revision);
    expect(await drafts.exportContent('owner-a', draft.id, hidden.revision)).toEqual({ text: '## Experience\n\nSafe deployments' });
    const shown = await otherDrafts.update('owner-a', draft.id, hidden.revision, [
      { text: original[0].text, structure, hidden: false }, { text: original[1].text, structure },
    ]);
    if (!shown || typeof shown === 'string') throw new Error('Visibility restore did not save');
    expect(shown.reviewedAt).toBeNull();
    expect(shown.blocks).toEqual([{ ...original[0], hidden: false }, original[1]]);
    expect(await drafts.get('owner-a', draft.id)).toEqual(shown);
    await drafts.review('owner-a', draft.id, shown.revision);
    expect(await drafts.exportContent('owner-a', draft.id, shown.revision)).toEqual({
      text: '## Experience\n\nEngineer\n- Built services\n\nSafe deployments',
    });
  });

  it('rejects review and export when every block is hidden, including newly created drafts', async () => {
    const original = blocks.map(block => ({ ...block, hidden: true }));
    const draft = await saveDraft('draft-all-hidden', { blocks: original });
    expect(await drafts.get('owner-a', draft.id)).toMatchObject({ blocks: original });
    expect(await drafts.review('owner-a', draft.id, draft.revision)).toBe('conflict');
    expect(await drafts.exportContent('owner-a', draft.id, draft.revision)).toBe('conflict');
    const shown = await drafts.update('owner-a', draft.id, draft.revision, original.map((block, index) => ({
      text: block.text, hidden: index !== 0,
    })));
    if (!shown || typeof shown === 'string') throw new Error('Visibility restore did not save');
    expect(await drafts.review('owner-a', draft.id, shown.revision)).toMatchObject({ reviewedAt: expect.any(String) });
    const hidden = await drafts.update('owner-a', draft.id, shown.revision, original.map(block => ({ text: block.text, hidden: true })));
    if (!hidden || typeof hidden === 'string') throw new Error('Visibility edit did not save');
    expect(await drafts.review('owner-a', draft.id, hidden.revision)).toBe('conflict');
    expect(await drafts.exportContent('owner-a', draft.id, hidden.revision)).toBe('conflict');
  });

  it('rejects a stale visibility edit after a concurrent update', async () => {
    const draft = await saveDraft('draft-visibility-race');
    const [first, second] = await Promise.all([
      drafts.update('owner-a', draft.id, draft.revision, blocks.map(block => ({ text: block.text, hidden: true }))),
      otherDrafts.update('owner-a', draft.id, draft.revision, blocks.map(block => ({ text: block.text, hidden: false }))),
    ]);
    expect([first, second].filter(result => result === 'conflict')).toEqual(['conflict']);
    expect(await drafts.get('owner-a', draft.id)).toEqual(first === 'conflict' ? second : first);
  });

  it('clears all evidence when a rewritten block matches another saved block', async () => {
    const structure = { sectionId: 'experience', heading: 'Experience', sectionKind: 'experience', blockKind: 'experience' } as const;
    const original = [
      { text: 'Built services', evidence: 'Built services', structure: { ...structure, itemEvidence: ['Built services'] } },
      { text: 'Safe deployments', evidence: 'safe deployments', structure: { ...structure, itemEvidence: ['safe deployments'] } },
    ];
    const draft = await saveDraft('draft-rewrite-collision', { blocks: original });
    const saved = await drafts.update('owner-a', draft.id, draft.revision, [
      { text: original[1].text, structure, clearEvidence: true },
    ]);
    if (!saved || typeof saved === 'string') throw new Error('Rewrite did not save');
    expect(saved.blocks).toEqual([{ text: original[1].text, evidence: null, structure }]);
    expect(await otherDrafts.get('owner-a', draft.id)).toMatchObject({ blocks: saved.blocks });
  });

  it('preserves unique evidence across insertions, deletions and reorders without moving ambiguous duplicates', async () => {
    const structure = { sectionId: 'skills', heading: 'Skills', sectionKind: 'section', blockKind: 'bullet_list' } as const;
    const otherStructure = { ...structure, sectionId: 'other' };
    const original = [
      { text: 'First', evidence: 'Built services', structure: { ...structure, itemEvidence: ['Built services'] } },
      { text: 'Duplicate', evidence: 'Built services', structure: { ...structure, itemEvidence: ['Built services'] } },
      { text: 'Duplicate', evidence: 'safe deployments', structure: { ...structure, itemEvidence: ['safe deployments'] } },
      { text: 'Last', evidence: 'safe deployments', structure: { ...structure, itemEvidence: ['safe deployments'] } },
      { text: 'First', evidence: 'ran safe deployments', structure: otherStructure },
      { text: 'Legacy', evidence: 'Built services' },
    ];
    const draft = await saveDraft('draft-evidence-moves', { blocks: original });
    await drafts.review('owner-a', draft.id, draft.revision);
    const edits = [
      { text: 'Inserted', structure },
      { text: 'Duplicate', structure },
      { text: 'Last', structure },
      { text: 'First', structure: otherStructure },
      { text: 'First', structure },
      { text: 'Legacy' },
      { text: 'Duplicate', structure },
    ];
    const saved = await drafts.update('owner-a', draft.id, draft.revision, edits);
    if (!saved || typeof saved === 'string') throw new Error('Edit did not save');
    expect(saved.reviewedAt).toBeNull();
    expect(saved.blocks).toEqual([
      { ...edits[0], evidence: null },
      { ...edits[1], evidence: null },
      original[3],
      original[4],
      original[0],
      original[5],
      { ...edits[6], evidence: null },
    ]);

    const nextEdits = [
      { text: 'Last', structure },
      { text: 'First edited', structure },
      { text: 'Legacy' },
      { text: 'Duplicate', structure },
    ];
    const next = await drafts.update('owner-a', draft.id, saved.revision, nextEdits);
    if (!next || typeof next === 'string') throw new Error('Second edit did not save');
    expect(next.blocks).toEqual([
      original[3],
      { ...nextEdits[1], evidence: null },
      original[5],
      { ...nextEdits[3], evidence: null },
    ]);
  });

  it('retains duplicate evidence only when every block stays in the same position', async () => {
    const structure = { sectionId: 'skills', heading: 'Skills', sectionKind: 'section', blockKind: 'bullet_list' } as const;
    const duplicates = [
      { text: 'Duplicate', evidence: 'Built services', structure: { ...structure, itemEvidence: ['Built services'] } },
      { text: 'Duplicate', evidence: 'safe deployments', structure: { ...structure, itemEvidence: ['safe deployments'] } },
    ];
    const draft = await saveDraft('draft-duplicate-deletion', { blocks: duplicates });
    const unchanged = await drafts.update('owner-a', draft.id, draft.revision, duplicates.map(({ text }) => ({ text, structure })));
    if (!unchanged || typeof unchanged === 'string') throw new Error('Unchanged edit did not save');
    expect(unchanged.blocks).toEqual(duplicates);
    const deleted = await drafts.update('owner-a', draft.id, unchanged.revision, [{ text: 'Duplicate', structure }]);
    if (!deleted || typeof deleted === 'string') throw new Error('Deletion did not save');
    expect(deleted.blocks).toEqual([{ text: 'Duplicate', structure, evidence: null }]);
  });

  it('retains duplicate evidence when only another section changes', async () => {
    const structure = { sectionId: 'skills', heading: 'Skills', sectionKind: 'section', blockKind: 'bullet_list' } as const;
    const other = { ...structure, sectionId: 'education', heading: 'Education' };
    const original = [
      { text: 'Old education', evidence: 'Built services', structure: other },
      { text: 'Duplicate', evidence: 'Built services', structure: { ...structure, itemEvidence: ['Built services'] } },
      { text: 'Duplicate', evidence: 'safe deployments', structure: { ...structure, itemEvidence: ['safe deployments'] } },
    ];
    const draft = await saveDraft('draft-duplicate-other-section', { blocks: original });
    const saved = await drafts.update('owner-a', draft.id, draft.revision, [
      { text: 'New education', structure: other },
      { text: 'Additional education', structure: other },
      { text: 'Duplicate', structure },
      { text: 'Duplicate', structure },
    ]);
    if (!saved || typeof saved === 'string') throw new Error('Edit did not save');
    expect(saved.blocks.slice(2)).toEqual(original.slice(1));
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
