import { beforeEach, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), createRun: vi.fn(), updateAnswers: vi.fn(), saveAnswer: vi.fn(), saveEvaluation: vi.fn(), delete: vi.fn() }));
vi.mock('../../../../lib/interview/backend', () => ({ getInterviewSessionRepository: () => repo }));
vi.mock('../../../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => request.headers.get('cookie') ? { ownerId: 'owner_12345678' } : null,
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));
import { GET, POST } from './route';
import { DELETE, PATCH } from './[id]/route';
import { PATCH as PATCH_ANSWER } from './[id]/answer/route';
import { PATCH as PATCH_EVALUATION } from './[id]/evaluation/route';

const question = { question: 'Tell me about services', rationale: 'Relevant experience', talkingPoints: ['Describe the work'], answerStructure: 'Context and result', jobEvidence: 'TypeScript', cvEvidence: 'Built services' };
const input = { applicationId: 'application_12345678', model: 'test-model', consent: true, result: { questions: [question] } };
const runInput = { ...input, questionCount: 4, language: 'job', cvSource: 'source', result: { questions: Array(4).fill(question) } };
const context = { params: Promise.resolve({ id: 'session_12345678' }) };
function request(method: string, body?: unknown, origin = 'http://localhost', authenticated = true) {
  return new Request('http://localhost/api/v1/interview-sessions', { method, headers: { origin, ...(authenticated ? { cookie: 'session=x' } : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
}
beforeEach(() => vi.resetAllMocks());

describe('interview sessions API', () => {
  it('requires authentication and checks mutation origins', async () => {
    expect((await GET(request('GET', undefined, 'http://localhost', false))).status).toBe(401);
    expect((await POST(request('POST', input, 'http://evil.test'))).status).toBe(403);
    expect((await PATCH(request('PATCH', { answers: ['answer'] }, 'http://evil.test'), context)).status).toBe(403);
    expect((await PATCH_ANSWER(request('PATCH', { index: 0, text: 'answer' }, 'http://localhost', false), context)).status).toBe(401);
    expect((await PATCH_EVALUATION(request('PATCH', { index: 0, evaluation: {} }, 'http://localhost', false), context)).status).toBe(401);
    expect((await PATCH_ANSWER(request('PATCH', { index: 0, text: 'answer' }, 'http://evil.test'), context)).status).toBe(403);
    expect((await PATCH_EVALUATION(request('PATCH', { index: 0, evaluation: {} }, 'http://evil.test'), context)).status).toBe(403);
    expect((await DELETE(request('DELETE', undefined, 'http://evil.test'), context)).status).toBe(403);
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.createRun).not.toHaveBeenCalled();
  });
  it('lists and creates legacy or run sessions through the authenticated owner', async () => {
    repo.list.mockResolvedValue([{ id: 'session_12345678' }]);
    expect(await (await GET(request('GET'))).json()).toEqual({ data: [{ id: 'session_12345678' }] });
    expect(repo.list).toHaveBeenCalledWith('owner_12345678');
    const session = { id: 'session_12345678', applicationId: input.applicationId, model: input.model, result: input.result, answers: [''], createdAt: '2026-01-01T00:00:00.000Z' };
    repo.create.mockResolvedValueOnce(session).mockResolvedValueOnce(null).mockResolvedValueOnce('invalid_evidence');
    const created = await POST(request('POST', input));
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual(session);
    expect(repo.create).toHaveBeenCalledWith('owner_12345678', expect.any(String), { applicationId: input.applicationId, model: input.model, result: input.result });
    expect((await POST(request('POST', input))).status).toBe(404);
    expect((await POST(request('POST', input))).status).toBe(400);
    const runSession = { ...session, status: 'in_progress' };
    repo.createRun.mockResolvedValueOnce(runSession).mockResolvedValueOnce(null).mockResolvedValueOnce('invalid_evidence');
    expect((await POST(request('POST', runInput))).status).toBe(201);
    expect(repo.createRun).toHaveBeenCalledWith('owner_12345678', expect.any(String), { applicationId: runInput.applicationId, model: runInput.model, questionCount: 4, language: 'job', cvSource: 'source', result: runInput.result });
    expect((await POST(request('POST', runInput))).status).toBe(404);
    expect((await POST(request('POST', runInput))).status).toBe(400);
  });
  it('rejects missing consent, secrets, malformed output and oversized answers', async () => {
    for (const body of [{ ...input, consent: false }, { ...input, apiKey: 'secret' }, { ...input, result: { questions: [{ ...question, cvEvidence: ' ' }] } }, { ...input, result: { questions: Array(13).fill(question) } }]) {
      expect((await POST(request('POST', body))).status).toBe(400);
    }
    expect((await PATCH(request('PATCH', { answers: ['x'.repeat(10001)] }), context)).status).toBe(400);
    expect((await POST(request('POST', { ...input, model: 'model\0' }))).status).toBe(400);
    expect((await POST(request('POST', { ...input, result: { questions: [{ ...question, question: 'text\0' }] } }))).status).toBe(400);
    expect((await PATCH(request('PATCH', { answers: ['answer\0'] }), context)).status).toBe(400);
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.updateAnswers).not.toHaveBeenCalled();
  });
  it('saves legacy answers only while active', async () => {
    repo.updateAnswers.mockResolvedValueOnce({ id: 'session_12345678', answers: ['Practice'] }).mockResolvedValueOnce('invalid_answers').mockResolvedValueOnce('session_not_active').mockResolvedValueOnce(null);
    const response = await PATCH(request('PATCH', { answers: ['Practice'] }), context);
    expect(response.status).toBe(200);
    expect((await response.json()).answers).toEqual(['Practice']);
    expect(repo.updateAnswers).toHaveBeenCalledWith('owner_12345678', 'session_12345678', ['Practice']);
    expect((await PATCH(request('PATCH', { answers: ['a', 'b'] }), context)).status).toBe(400);
    expect((await PATCH(request('PATCH', { answers: ['a'] }), context)).status).toBe(409);
    expect((await PATCH(request('PATCH', { answers: ['a'] }), context)).status).toBe(404);
  });
  it('saves answers/evaluations and maps inactive or invalid requests', async () => {
    const session = { id: 'session_12345678', status: 'in_progress', answers: ['saved'] };
    repo.saveAnswer.mockResolvedValueOnce(session).mockResolvedValueOnce('invalid_index').mockResolvedValueOnce('session_not_active').mockResolvedValueOnce(null);
    expect((await PATCH_ANSWER(request('PATCH', { index: 0, text: 'saved' }), context)).status).toBe(200);
    expect(repo.saveAnswer).toHaveBeenCalledWith('owner_12345678', 'session_12345678', 0, 'saved');
    expect((await PATCH_ANSWER(request('PATCH', { index: 5, text: 'bad' }), context)).status).toBe(400);
    expect((await PATCH_ANSWER(request('PATCH', { index: 0, text: 'late' }), context)).status).toBe(409);
    expect((await PATCH_ANSWER(request('PATCH', { index: 0, text: 'missing' }), context)).status).toBe(404);
    const evaluation = { score: 90, strengths: ['Clear'], improvements: ['None'], missingPoints: [], relevance: 'Relevant', relevanceScore: 90, suggestedAnswer: '[review]' };
    repo.saveEvaluation.mockResolvedValueOnce({ ...session, evaluations: [evaluation] }).mockResolvedValueOnce('invalid_index').mockResolvedValueOnce('session_not_active').mockResolvedValueOnce('answer_not_submitted').mockResolvedValueOnce(null);
    expect((await PATCH_EVALUATION(request('PATCH', { index: 0, evaluation }), context)).status).toBe(200);
    expect(repo.saveEvaluation).toHaveBeenCalledWith('owner_12345678', 'session_12345678', 0, evaluation);
    expect((await PATCH_EVALUATION(request('PATCH', { index: 5, evaluation }), context)).status).toBe(400);
    expect((await PATCH_EVALUATION(request('PATCH', { index: 0, evaluation }), context)).status).toBe(409);
    expect((await PATCH_EVALUATION(request('PATCH', { index: 0, evaluation }), context)).status).toBe(409);
    expect((await PATCH_EVALUATION(request('PATCH', { index: 0, evaluation }), context)).status).toBe(404);
  });
  it('deletes only owned sessions', async () => {
    repo.delete.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await DELETE(request('DELETE'), context)).status).toBe(204);
    expect((await DELETE(request('DELETE'), context)).status).toBe(404);
    expect(repo.delete).toHaveBeenCalledWith('owner_12345678', 'session_12345678');
  });
});
