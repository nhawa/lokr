import { beforeEach, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), getInput: vi.fn(), complete: vi.fn(), fail: vi.fn(), delete: vi.fn() }));
vi.mock('../../../../lib/ai-match/backend', () => ({ getAiMatchTaskRepository: () => repo }));
vi.mock('../../../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => request.headers.get('cookie') ? { ownerId: 'owner_12345678' } : null,
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));
import { GET, POST } from './route';
import { DELETE, PATCH } from './[taskId]/route';

const input = { jobId: 'job_12345678', resumeId: 'resume_12345678', resumeVersionId: 'version_12345678', model: 'test-model', consent: true };
const criterion = { requirement: 'TypeScript', status: 'supported', evidence: 'TypeScript services' };
const context = { params: Promise.resolve({ taskId: 'task_12345678' }) };
function request(method: string, body?: unknown, origin = 'http://localhost', authenticated = true) {
  return new Request('http://localhost/api/v1/ai-match-tasks', { method, headers: { origin, ...(authenticated ? { cookie: 'session=x' } : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
}
beforeEach(() => { vi.resetAllMocks(); });

describe('AI match tasks', () => {
  it('requires a session and trusted origin', async () => {
    expect((await GET(request('GET', undefined, 'http://localhost', false))).status).toBe(401);
    expect((await POST(request('POST', input, 'http://evil.test'))).status).toBe(403);
    expect(repo.create).not.toHaveBeenCalled();
  });
  it('lists only owner tasks and creates with consent and owned references', async () => {
    repo.list.mockResolvedValue([{ id: 'task_12345678' }]);
    expect(await (await GET(request('GET'))).json()).toEqual({ data: [{ id: 'task_12345678' }] });
    expect(repo.list).toHaveBeenCalledWith('owner_12345678');
    repo.create.mockResolvedValue({ id: 'task_12345678', status: 'pending' });
    const created = await POST(request('POST', input));
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ id: 'task_12345678', status: 'pending' });
    expect(repo.create).toHaveBeenCalledWith('owner_12345678', expect.any(String), { jobId: input.jobId, resumeId: input.resumeId, resumeVersionId: input.resumeVersionId, model: input.model });
    repo.create.mockResolvedValue(null);
    expect((await POST(request('POST', input))).status).toBe(404);
  });
  it('rejects missing consent, secret or source text', async () => {
    for (const body of [{ ...input, consent: false }, { ...input, apiKey: 'secret' }, { ...input, job: 'private' }]) expect((await POST(request('POST', body))).status).toBe(400);
    expect(repo.create).not.toHaveBeenCalled();
  });
  it('validates evidence against server input and computes the score', async () => {
    repo.getInput.mockResolvedValue({ jobDescription: 'Requires TypeScript', resumeText: 'Built TypeScript services' });
    repo.complete.mockResolvedValue({ status: 'completed', score: 100 });
    const response = await PATCH(request('PATCH', { result: { criteria: [criterion] } }), context);
    expect(response.status).toBe(200);
    expect(repo.complete).toHaveBeenCalledWith('owner_12345678', 'task_12345678', { result: { criteria: [criterion] }, score: 100 });
    expect((await PATCH(request('PATCH', { result: { criteria: [{ ...criterion, evidence: 'invented' }] } }), context)).status).toBe(400);
    expect((await PATCH(request('PATCH', { result: { criteria: [criterion] }, score: 100 }), context)).status).toBe(400);
    expect(repo.complete).toHaveBeenCalledTimes(1);
  });
  it('stores formatting-tolerant evidence only as an exact source excerpt', async () => {
    repo.getInput.mockResolvedValue({ jobDescription: 'Requires TypeScript', resumeText: 'Built **TypeScript, SQL** services' });
    repo.complete.mockResolvedValue({ status: 'completed', score: 100 });
    const response = await PATCH(request('PATCH', { result: { criteria: [{ ...criterion, evidence: '**TypeScript**' }] } }), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'completed', score: 100 });
    expect(repo.complete).toHaveBeenCalledWith('owner_12345678', 'task_12345678', { result: { criteria: [{ ...criterion, evidence: 'TypeScript' }] }, score: 100 });
    expect((await PATCH(request('PATCH', { result: { criteria: [{ ...criterion, evidence: '**Python**' }] } }), context)).status).toBe(400);
    expect(repo.complete).toHaveBeenCalledTimes(1);
  });
  it('accepts a disclosed unclear criterion but rejects ungrounded or falsely marked support', async () => {
    repo.getInput.mockResolvedValue({ jobDescription: 'Requires TypeScript', resumeText: 'Built TypeScript services' });
    repo.complete.mockResolvedValue({ status: 'completed', score: null });
    const unclear = { requirement: 'TypeScript', status: 'unclear', evidence: '', evidenceIssue: 'unverified_provider_quote' };
    const response = await PATCH(request('PATCH', { result: { criteria: [unclear] } }), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'completed', score: null });
    expect(repo.complete).toHaveBeenCalledWith('owner_12345678', 'task_12345678', { result: { criteria: [unclear] }, score: null });
    expect((await PATCH(request('PATCH', { result: { criteria: [{ ...criterion, evidence: 'invented' }] } }), context)).status).toBe(400);
    expect((await PATCH(request('PATCH', { result: { criteria: [{ ...criterion, evidenceIssue: 'unverified_provider_quote' }] } }), context)).status).toBe(400);
    expect(repo.complete).toHaveBeenCalledTimes(1);
  });
  it('only updates pending owned tasks and saves safe failure codes', async () => {
    repo.getInput.mockResolvedValue(null);
    expect((await PATCH(request('PATCH', { result: { criteria: [criterion] } }), context)).status).toBe(404);
    repo.fail.mockResolvedValue({ status: 'failed' });
    expect((await PATCH(request('PATCH', { failureCode: 'network_error' }), context)).status).toBe(200);
    expect(repo.fail).toHaveBeenCalledWith('owner_12345678', 'task_12345678', 'network_error');
    expect((await PATCH(request('PATCH', { failureCode: 'interrupted' }), context)).status).toBe(200);
    expect(repo.fail).toHaveBeenLastCalledWith('owner_12345678', 'task_12345678', 'interrupted');
    expect((await PATCH(request('PATCH', { failureCode: 'secret details' }), context)).status).toBe(400);
  });
  it('records only validated diagnostic categories for owned failed tasks', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    repo.fail.mockResolvedValueOnce({ status: 'failed' }).mockResolvedValueOnce(null);
    const response = await PATCH(request('PATCH', { failureCode: 'invalid_response', diagnostic: 'cv_quote_mismatch' }), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'failed' });
    expect(warning).toHaveBeenCalledWith('[CV match] Task failed', { taskId: 'task_12345678', failureCode: 'invalid_response', diagnostic: 'cv_quote_mismatch' });
    expect((await PATCH(request('PATCH', { failureCode: 'invalid_response', diagnostic: 'private CV text' }), context)).status).toBe(400);
    expect((await PATCH(request('PATCH', { failureCode: 'network_error', diagnostic: 'cv_quote_mismatch' }), context)).status).toBe(400);
    expect((await PATCH(request('PATCH', { failureCode: 'invalid_response', diagnostic: 'cv_quote_mismatch' }, 'http://localhost', false), context)).status).toBe(401);
    expect((await PATCH(request('PATCH', { failureCode: 'invalid_response', diagnostic: 'cv_quote_mismatch' }), context)).status).toBe(404);
    expect(warning).toHaveBeenCalledTimes(1);
    warning.mockRestore();
  });
  it('deletes only an owned task', async () => {
    repo.delete.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await DELETE(request('DELETE'), context)).status).toBe(204);
    expect((await DELETE(request('DELETE'), context)).status).toBe(404);
    expect(repo.delete).toHaveBeenCalledWith('owner_12345678', 'task_12345678');
    expect((await DELETE(request('DELETE', undefined, 'http://evil.test'), context)).status).toBe(403);
  });
});
