import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as TailoringBackend from '../../../../lib/tailoring/backend';
import type { TailoredDraft } from '../../../../lib/tailoring/contract';
import { GET as listDrafts, POST as createDraft } from './route';
import { DELETE as deleteDraft, GET as getDraft, PATCH as patchDraft } from './[draftId]/route';
import { POST as reviewDraft } from './[draftId]/review/route';
import { GET as exportDraft } from './[draftId]/export/route';
import { GET as listStudioJobs } from './studio/route';
import { GET as getCoverLetter, PUT as putCoverLetter } from './[draftId]/cover-letter/route';

const repo = vi.hoisted(() => ({ list: vi.fn(), listStudioJobs: vi.fn(), create: vi.fn(), get: vi.fn(), update: vi.fn(), review: vi.fn(), delete: vi.fn(), exportContent: vi.fn(), getCoverLetter: vi.fn(), saveCoverLetter: vi.fn() }));
const renderCvPdf = vi.hoisted(() => vi.fn());
vi.mock('../../../../lib/resumes/pdf', () => ({ renderCvPdf }));
vi.mock('../../../../lib/tailoring/backend', async importOriginal => ({
  ...await importOriginal<typeof TailoringBackend>(), getTailoredDraftRepository: () => repo,
}));
vi.mock('../../../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => request.headers.get('cookie') ? { ownerId: 'owner_12345678' } : null,
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));

const blocks = [{ text: '## Experience\n\nBuilt services', evidence: 'Built services' }, { text: 'Selected projects', evidence: null }];
const stored = { jobId: 'job_12345678', resumeId: 'resume_12345678', resumeVersionId: 'version_12345678', sourceRevision: 'rev_source_12345678', model: 'test-model', blocks };
const input = { ...stored, consent: true };
const draft: TailoredDraft = { ...stored, id: 'draft_12345678', revision: 'rev_draft_12345678', reviewedAt: null, sourceText: 'Built services for clients', createdAt: '2026-01-01T00:00:00.000Z' };
const context = { params: Promise.resolve({ draftId: draft.id }) };
const historyQuery = `?jobId=${draft.jobId}`;
const exportQuery = `?revision=${draft.revision}`;
const edit = { revision: draft.revision, blocks: [{ text: 'A corrected statement' }] };
const review = { revision: draft.revision, confirm: true };

function request(method: string, body?: unknown, { path = '', origin = 'http://localhost', authenticated = true } = {}) {
  return new Request(`http://localhost/api/v1/tailored-cvs${path}`, {
    method, headers: { origin, ...(authenticated && { cookie: 'session=x' }), 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => vi.resetAllMocks());

describe('Tailored CV API', () => {
  it('authenticates and returns the owner studio catalog', async () => {
    expect((await listStudioJobs(request('GET', undefined, { authenticated: false }))).status).toBe(401);
    const jobs = [{ id: 'job_12345678', title: 'Engineer', company: 'Example', description: 'Role', archived: true }];
    repo.listStudioJobs.mockResolvedValue(jobs);
    const response = await listStudioJobs(request('GET'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: jobs });
    expect(repo.listStudioJobs).toHaveBeenCalledWith('owner_12345678');
  });

  it('requires authentication to read private drafts and same-origin mutations', async () => {
    const authenticated = false;
    const origin = 'http://cross-origin.test';
    expect((await listDrafts(request('GET', undefined, { path: historyQuery, authenticated }))).status).toBe(401);
    expect((await getDraft(request('GET', undefined, { authenticated }), context)).status).toBe(401);
    expect((await exportDraft(request('GET', undefined, { path: exportQuery, authenticated }), context)).status).toBe(401);
    expect((await createDraft(request('POST', input, { origin }))).status).toBe(403);
    expect((await patchDraft(request('PATCH', edit, { origin }), context)).status).toBe(403);
    expect((await reviewDraft(request('POST', review, { origin }), context)).status).toBe(403);
    expect((await deleteDraft(request('DELETE', undefined, { origin }), context)).status).toBe(403);
    expect(renderCvPdf).not.toHaveBeenCalled();
  });

  it('authorizes, validates and saves private cover letters', async () => {
    expect((await getCoverLetter(request('GET', undefined, { authenticated: false }), context)).status).toBe(401);
    expect((await putCoverLetter(request('PUT', { text: 'Hello' }, { authenticated: false }), context)).status).toBe(401);
    expect((await putCoverLetter(request('PUT', { text: 'Hello' }, { origin: 'http://cross-origin.test' }), context)).status).toBe(403);
    for (const body of [{ text: '' }, { text: ' \n ' }, { text: 'a'.repeat(4001) }, { text: 'x', extra: true }, { text: 42 }, {}]) {
      expect((await putCoverLetter(request('PUT', body), context)).status).toBe(400);
    }
    expect(repo.saveCoverLetter).not.toHaveBeenCalled();
    repo.getCoverLetter.mockResolvedValueOnce({ text: null }).mockResolvedValueOnce(null);
    const empty = await getCoverLetter(request('GET'), context);
    expect(empty.headers.get('cache-control')).toBe('no-store');
    expect(await empty.json()).toEqual({ text: null });
    expect((await getCoverLetter(request('GET'), context)).status).toBe(404);
    repo.saveCoverLetter.mockResolvedValueOnce({ text: 'Hello' }).mockResolvedValueOnce(null);
    const saved = await putCoverLetter(request('PUT', { text: 'Hello' }), context);
    expect(await saved.json()).toEqual({ text: 'Hello' });
    expect(repo.saveCoverLetter).toHaveBeenCalledWith('owner_12345678', draft.id, 'Hello');
    expect((await putCoverLetter(request('PUT', { text: 'Hello' }), context)).status).toBe(404);
  });

  it('returns saved history and detail without embedding the source snapshot in history', async () => {
    const { sourceText, ...fields } = draft;
    const summary = { ...fields, hasCoverLetter: true };
    repo.list.mockResolvedValue([summary, { ...summary, id: 'draft_87654321', hasCoverLetter: false }]);
    repo.get.mockResolvedValueOnce(draft).mockResolvedValueOnce(null);
    const history = await listDrafts(request('GET', undefined, { path: historyQuery }));
    expect(history.status).toBe(200);
    expect(history.headers.get('cache-control')).toBe('no-store');
    expect(await history.json()).toEqual({ data: [summary, { ...summary, id: 'draft_87654321', hasCoverLetter: false }] });
    expect(repo.list).toHaveBeenCalledWith('owner_12345678', draft.jobId);
    expect((await listDrafts(request('GET'))).status).toBe(400);
    expect(await (await getDraft(request('GET'), context)).json()).toEqual({ ...fields, sourceText });
    expect((await getDraft(request('GET'), context)).status).toBe(404);
  });

  it('creates drafts but rejects stale sources, unavailable sources, and invented quotes', async () => {
    repo.create.mockResolvedValueOnce(draft).mockResolvedValueOnce('conflict').mockResolvedValueOnce(null).mockResolvedValueOnce('invalid_evidence');
    const response = await createDraft(request('POST', input));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(draft);
    expect(repo.create).toHaveBeenCalledWith('owner_12345678', expect.any(String), stored);
    expect((await createDraft(request('POST', input))).status).toBe(409);
    expect((await createDraft(request('POST', input))).status).toBe(404);
    const invalid = await createDraft(request('POST', input));
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ code: 'validation_failed', issues: [{ path: 'blocks', code: 'invalid_evidence' }] });
  });

  it('accepts a compatible provider model identifier containing slash and colon', async () => {
    const model = 'baidu/ernie-5.5-flash-preview:free';
    repo.create.mockResolvedValueOnce({ ...draft, model });
    const response = await createDraft(request('POST', { ...input, model }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ model });
    expect(repo.create).toHaveBeenCalledWith('owner_12345678', expect.any(String), { ...stored, model });
  });

  it('accepts structured create and edit blocks but rejects client-supplied edit evidence', async () => {
    const structure = { sectionId: 'experience-1', heading: 'Experience', sectionKind: 'experience', blockKind: 'experience' } as const;
    const structured = { text: 'Built services', evidence: 'Built services', structure: { ...structure, itemEvidence: ['Built services', null] } };
    repo.create.mockResolvedValueOnce({ ...draft, blocks: [structured] });
    const created = await createDraft(request('POST', { ...input, blocks: [structured] }));
    expect(created.status).toBe(201);
    expect(repo.create).toHaveBeenCalledWith('owner_12345678', expect.any(String), { ...stored, blocks: [structured] });
    repo.update.mockResolvedValueOnce({ ...draft, blocks: [structured] });
    const edits = [{ text: structured.text, structure }];
    expect((await patchDraft(request('PATCH', { ...edit, blocks: edits }), context)).status).toBe(200);
    expect(repo.update).toHaveBeenCalledWith('owner_12345678', draft.id, draft.revision, edits);
    expect((await patchDraft(request('PATCH', { ...edit, blocks: [{ text: structured.text, structure: structured.structure }] }), context)).status).toBe(400);
    expect((await patchDraft(request('PATCH', { ...edit, blocks: [structured] }), context)).status).toBe(400);
    expect((await createDraft(request('POST', { ...input, blocks: [{ ...structured, structure: { ...structure, sectionKind: 'other' } }] }))).status).toBe(400);
    expect((await createDraft(request('POST', { ...input, blocks: [{ ...structured, structure: { ...structure, heading: 'Experience\nInjected' } }] }))).status).toBe(400);
    expect((await patchDraft(request('PATCH', { ...edit, blocks: [{ text: structured.text, structure: { ...structure, sectionId: 'id\ninjected' } }] }), context)).status).toBe(400);
  });

  it('passes boolean visibility through create and edit and rejects invalid visibility', async () => {
    const hidden = { ...blocks[0], hidden: true };
    repo.create.mockResolvedValueOnce({ ...draft, blocks: [hidden] });
    expect((await createDraft(request('POST', { ...input, blocks: [hidden] }))).status).toBe(201);
    expect(repo.create).toHaveBeenCalledWith('owner_12345678', expect.any(String), { ...stored, blocks: [hidden] });
    const edits = [{ text: hidden.text, hidden: false, clearEvidence: true }];
    repo.update.mockResolvedValueOnce({ ...draft, blocks: [{ ...hidden, hidden: false }] });
    expect((await patchDraft(request('PATCH', { ...edit, blocks: edits }), context)).status).toBe(200);
    expect(repo.update).toHaveBeenCalledWith('owner_12345678', draft.id, draft.revision, edits);
    expect((await createDraft(request('POST', { ...input, blocks: [{ ...hidden, hidden: 'true' }] }))).status).toBe(400);
    expect((await patchDraft(request('PATCH', { ...edit, blocks: [{ text: hidden.text, hidden: null }] }), context)).status).toBe(400);
    expect((await patchDraft(request('PATCH', { ...edit, blocks: [{ text: hidden.text, clearEvidence: 'true' }] }), context)).status).toBe(400);
    expect((await createDraft(request('POST', { ...input, blocks: [{ ...hidden, clearEvidence: true }] }))).status).toBe(400);
  });

  it('rejects extra input, invalid text, excessive draft size, and missing confirmations', async () => {
    const oversized = Array.from({ length: 25 }, () => ({ text: 'x'.repeat(4000), evidence: null }));
    for (const invalid of [
      { ...input, consent: false },
      { ...input, apiKey: 'synthetic-not-a-key' },
      { ...input, sourceText: 'Client supplied source' },
      { ...input, rawProviderResponse: { output: [] } },
      { ...input, blocks: [{ text: 'Blank evidence', evidence: ' ' }] },
      { ...input, blocks: [{ text: 'Broken text\0', evidence: null }] },
      { ...input, blocks: [{ text: '\uD800', evidence: null }] },
      { ...input, blocks: oversized },
    ]) expect((await createDraft(request('POST', invalid))).status).toBe(400);
    expect((await patchDraft(request('PATCH', { ...edit, blocks }), context)).status).toBe(400);
    expect((await reviewDraft(request('POST', { ...review, confirm: false }), context)).status).toBe(400);
    const malformed = await createDraft(new Request('http://localhost/api/v1/tailored-cvs', { method: 'POST', body: '{', headers: { cookie: 'session=x', origin: 'http://localhost' } }));
    expect(await malformed.json()).toMatchObject({ code: 'malformed_request' });
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.review).not.toHaveBeenCalled();
  });

  it('saves edits, reports stale revisions, and deletes only the owned draft', async () => {
    const saved = { ...draft, revision: 'rev_edited_12345678', blocks: [{ ...edit.blocks[0], evidence: null }] };
    repo.update.mockResolvedValueOnce(saved).mockResolvedValueOnce('conflict');
    expect(await (await patchDraft(request('PATCH', edit), context)).json()).toEqual(saved);
    expect((await patchDraft(request('PATCH', edit), context)).status).toBe(409);
    const reviewed = { ...saved, reviewedAt: '2026-01-02T00:00:00.000Z' };
    repo.review.mockResolvedValueOnce('conflict').mockResolvedValueOnce(reviewed);
    expect((await reviewDraft(request('POST', review), context)).status).toBe(409);
    expect(await (await reviewDraft(request('POST', { ...review, revision: saved.revision }), context)).json()).toEqual(reviewed);
    repo.delete.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect((await deleteDraft(request('DELETE'), context)).status).toBe(404);
    const deleted = await deleteDraft(request('DELETE'), context);
    expect(deleted.status).toBe(204);
    expect(await deleted.text()).toBe('');
    expect(repo.delete).toHaveBeenCalledWith('owner_12345678', draft.id);
  });

  it('renders only a saved reviewed revision and requires the exact revision query', async () => {
    const text = `${blocks[0].text}\n\n${blocks[1].text}`;
    repo.exportContent.mockResolvedValueOnce('conflict').mockResolvedValueOnce(null).mockResolvedValueOnce({ text });
    expect((await exportDraft(request('GET'), context)).status).toBe(400);
    expect((await exportDraft(request('GET', undefined, { path: exportQuery }), context)).status).toBe(409);
    expect((await exportDraft(request('GET', undefined, { path: exportQuery }), context)).status).toBe(404);
    expect(renderCvPdf).not.toHaveBeenCalled();
    renderCvPdf.mockResolvedValue(new Response('%PDF-synthetic', { headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store' } }));
    const exported = await exportDraft(request('GET', undefined, { path: `${exportQuery}&text=Untrusted+override` }), context);
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-type')).toBe('application/pdf');
    expect(await exported.text()).toBe('%PDF-synthetic');
    expect(renderCvPdf).toHaveBeenCalledWith(text, 'tailored-cv', expect.any(String));
    expect(repo.exportContent).toHaveBeenCalledWith('owner_12345678', draft.id, draft.revision);
  });
});
