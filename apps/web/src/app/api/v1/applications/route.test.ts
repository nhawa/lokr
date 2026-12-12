import { beforeEach, describe, expect, it, vi } from 'vitest';

const repository = { list: vi.fn(), create: vi.fn(), get: vi.fn(), update: vi.fn(), getTailoredSnapshot: vi.fn() };
vi.mock('../../../../lib/applications/backend', () => ({ getApplicationRepository: () => repository }));
vi.mock('../../../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => request.headers.get('cookie') === 'session=valid' ? { ownerId: 'owner-1' } : null,
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));
const renderCvPdf = vi.hoisted(() => vi.fn());
vi.mock('../../../../lib/resumes/pdf', () => ({ renderCvPdf }));
import { GET, POST } from './route';
import { GET as detail, PATCH } from './[applicationId]/route';
import { GET as exportSnapshot } from './[applicationId]/tailored-cv/export/route';

const input = { jobId: 'job-12345678', resumeVersionId: 'version-12345678' };
const application = { id: 'application-12345678', ...input, status: 'saved', nextAction: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', job: { title: 'Engineer', company: 'Example' }, resume: { label: 'CV', version: 1 } };
const context = { params: Promise.resolve({ applicationId: application.id }) };
function request(method: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/v1/applications', { method, headers: { cookie: 'session=valid', origin: 'http://localhost', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
}
beforeEach(() => vi.resetAllMocks());

describe('applications API', () => {
  it('exports only an owned, reviewed attachment snapshot', async () => {
    expect((await exportSnapshot(request('GET', undefined, { cookie: '' }), context)).status).toBe(401);
    repository.getTailoredSnapshot.mockResolvedValueOnce(null).mockResolvedValueOnce({ text: 'Original synthetic snapshot', reviewedAt: null }).mockResolvedValueOnce({ text: 'Original synthetic snapshot', reviewedAt: '2026-01-01T00:00:00.000Z' });
    expect((await exportSnapshot(request('GET'), context)).status).toBe(404);
    expect((await exportSnapshot(request('GET'), context)).status).toBe(409);
    renderCvPdf.mockResolvedValue(new Response('%PDF-synthetic', { headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store' } }));
    const response = await exportSnapshot(request('GET'), context);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(renderCvPdf).toHaveBeenCalledWith('Original synthetic snapshot', 'tailored-cv', expect.any(String));
    expect(repository.getTailoredSnapshot).toHaveBeenCalledWith('owner-1', application.id);
    expect((await exportSnapshot(request('GET'), { params: Promise.resolve({ applicationId: 'x' }) })).status).toBe(404);
  });
  it('uses session ownership for collection and creation', async () => {
    repository.list.mockResolvedValue([application]);
    repository.create.mockResolvedValueOnce(application).mockResolvedValueOnce(null);
    expect(await (await GET(request('GET'))).json()).toEqual({ data: [application] });
    expect(repository.list).toHaveBeenCalledWith('owner-1');
    const response = await POST(request('POST', input));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(application);
    expect(repository.create).toHaveBeenCalledWith('owner-1', expect.any(String), input);
    expect((await POST(request('POST', input))).status).toBe(404);
  });
  it('creates an application with a saved tailored CV snapshot and hides unavailable drafts', async () => {
    const selection = { ...input, tailoredDraftId: 'draft-12345678', tailoredDraftRevision: 'revision-12345678' };
    const tailoredCv = { draftId: selection.tailoredDraftId, revision: selection.tailoredDraftRevision, text: 'Tailored CV text' };
    repository.create.mockResolvedValueOnce({ ...application, tailoredCv }).mockResolvedValueOnce(null);
    const response = await POST(request('POST', selection));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ...application, tailoredCv });
    expect(repository.create).toHaveBeenCalledWith('owner-1', expect.any(String), selection);
    expect((await POST(request('POST', selection))).status).toBe(404);
  });
  it('validates requests and requires authentication and same origin', async () => {
    for (const body of [
      { ...input, ownerId: 'other' }, { ...input, jobId: 'x' }, {},
      { ...input, tailoredDraftId: 'x', tailoredDraftRevision: 'revision-12345678' },
      { ...input, tailoredDraftId: 'draft-12345678', tailoredDraftRevision: 'x' },
      { ...input, tailoredDraftId: 'draft-12345678' },
      { ...input, tailoredDraftRevision: 'revision-12345678' },
      { ...input, tailoredDraftId: null, tailoredDraftRevision: 'revision-12345678' },
    ]) expect((await POST(request('POST', body))).status).toBe(400);
    for (const body of [{}, { status: 'unknown' }, { note: '  ' }, { note: 'bad\0note' }, { note: 'x'.repeat(10001) }, { status: 'saved', ownerId: 'other' }, { nextAction: {} }, { nextAction: { text: ' ', dueAt: null } }, { nextAction: { text: 'x'.repeat(1001), dueAt: null } }, { nextAction: { text: 'bad\0text', dueAt: null } }, { nextAction: { text: 'Call', dueAt: 'not-a-date' } }, { nextAction: { text: 'Call', dueAt: '2026-01-01T12:00:00' } }, { nextAction: { text: 'Call', dueAt: null, ownerId: 'other' } }]) expect((await PATCH(request('PATCH', body), context)).status).toBe(400);
    expect((await PATCH(request('PATCH', { nextAction: { text: 'Call', dueAt: '2026-02-30T12:00:00Z' } }), context)).status).toBe(400);
    expect((await GET(request('GET', undefined, { cookie: '' }))).status).toBe(401);
    expect((await POST(request('POST', input, { origin: 'https://attacker.example' }))).status).toBe(403);
    expect((await PATCH(request('PATCH', { status: 'applied' }, { origin: 'https://attacker.example' }), context)).status).toBe(403);
    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });
  it('returns owned detail and updates, hiding missing or foreign applications', async () => {
    const savedDetail = { ...application, job: { ...application.job, description: 'Build TypeScript services.', sourceUrl: 'https://example.com/jobs/engineer' }, match: { score: 100, completedAt: application.updatedAt, result: { criteria: [{ requirement: 'TypeScript', status: 'supported', evidence: 'Built TypeScript services' }] } }, events: [] };
    repository.get.mockResolvedValueOnce(savedDetail).mockResolvedValueOnce(null);
    repository.update.mockResolvedValueOnce({ ...application, status: 'applied' }).mockResolvedValueOnce(null);
    const response = await detail(request('GET'), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(savedDetail);
    expect(repository.get).toHaveBeenCalledWith('owner-1', application.id);
    expect((await detail(request('GET'), context)).status).toBe(404);
    expect((await PATCH(request('PATCH', { status: 'applied', note: ' contacted ' }), context)).status).toBe(200);
    expect(repository.update).toHaveBeenCalledWith('owner-1', application.id, { status: 'applied', note: 'contacted' });
    expect((await PATCH(request('PATCH', { note: 'note' }), context)).status).toBe(404);
    expect((await detail(request('GET'), { params: Promise.resolve({ applicationId: 'x' }) })).status).toBe(404);
  });
  it('sets and clears next actions through an authorized mutation', async () => {
    const nextAction = { text: 'Follow up', dueAt: '2026-02-01T12:00:00Z' };
    repository.update.mockResolvedValueOnce({ ...application, nextAction }).mockResolvedValueOnce(application).mockResolvedValueOnce(null);
    const response = await PATCH(request('PATCH', { nextAction: { ...nextAction, text: ' Follow up ' } }), context);
    expect(await response.json()).toEqual({ ...application, nextAction });
    expect(repository.update).toHaveBeenCalledWith('owner-1', application.id, { nextAction });
    expect((await PATCH(request('PATCH', { nextAction: null }), context)).status).toBe(200);
    expect(repository.update).toHaveBeenLastCalledWith('owner-1', application.id, { nextAction: null });
    expect((await PATCH(request('PATCH', { nextAction }, { origin: 'https://attacker.example' }), context)).status).toBe(403);
    expect((await PATCH(request('PATCH', { nextAction }), context)).status).toBe(404);
  });
});
