import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMatchTask, deleteMatchTask, listMatchTasks, matchJob, updateMatchTask, validateMatch } from './client';

const job = 'Requires TypeScript and SQL.';
const resume = 'Built TypeScript services.';
const supported = { requirement: 'TypeScript', status: 'supported' as const, evidence: 'TypeScript services' };

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('matching', () => {
  it('calculates a deterministic equal-weight score excluding unclear criteria', () => {
    const result = validateMatch({ criteria: [supported, { requirement: 'SQL', status: 'partial', evidence: 'Built TypeScript' }, { requirement: 'Requires', status: 'unclear', evidence: '' }] }, job, resume);
    expect(result.score).toBe(75);
    expect(validateMatch({ criteria: [{ requirement: 'SQL', status: 'unclear', evidence: '' }] }, job, resume).score).toBeNull();
  });
  it('rejects fabricated, empty, duplicate and inappropriate evidence', () => {
    for (const criteria of [
      [{ ...supported, requirement: 'Python' }],
      [{ ...supported, evidence: 'Python' }],
      [{ ...supported, evidence: ' ' }],
      [{ ...supported, status: 'not_found' }],
      [supported, supported],
      [],
    ]) expect(() => validateMatch({ criteria }, job, resume)).toThrow();
  });
  it('resolves formatting-only differences to exact CV excerpts without accepting changed facts', () => {
    const source = 'Strong in **RabbitMQ, AWS** and **9+ years** of work.\nBuilt  TypeScript\nservices.';
    const result = validateMatch({ criteria: [
      { requirement: 'TypeScript', status: 'supported', evidence: '**RabbitMQ**' },
      { requirement: 'SQL', status: 'partial', evidence: '9+ years' },
      { requirement: 'Requires', status: 'supported', evidence: 'Built TypeScript services.' },
    ] }, job, source);
    expect(result.criteria.map(item => item.evidence)).toEqual(['RabbitMQ', '9+ years', 'Built  TypeScript\nservices.']);
    expect(result.criteria.every(item => source.includes(item.evidence))).toBe(true);
    for (const evidence of ['**', '10+ years', 'BuiltTypeScript services.', 'RabbitMQ, Azure']) {
      expect(() => validateMatch({ criteria: [{ ...supported, evidence }] }, job, source)).toThrow();
    }
    expect(validateMatch({ criteria: [{ ...supported, evidence: 'first last' }] }, job, 'first **  last').criteria[0].evidence).toBe('first **  last');
    expect(() => validateMatch({ criteria: [{ ...supported, evidence: 'first last' }] }, job, `first${' '.repeat(1000)}last`)).toThrow();
  });
  it('sends only directly to OpenAI and validates its structured response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: JSON.stringify({ criteria: [supported] }) } }] }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(matchJob({ key: 'test-key', model: 'test-model', job, resume })).resolves.toMatchObject({ score: 100 });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.openai.com/v1/chat/completions');
    expect(fetchMock.mock.calls[0][1].credentials).toBe('omit');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.response_format).toMatchObject({ type: 'json_schema', json_schema: { name: 'resume_match', strict: true } });
  });
  it('requests a JSON object with the same schema in the system prompt and validates the result', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ choices: [{ message: { content: JSON.stringify({ criteria: [supported] }) } }] })));
    vi.stubGlobal('fetch', fetchMock);
    await matchJob({ key: 'test-key', model: 'test-model', job, resume });
    const schema = JSON.parse(fetchMock.mock.calls[0][1].body).response_format.json_schema.schema;
    await expect(matchJob({ key: 'test-key', model: 'test-model', job, resume, baseURL: 'https://provider.example/v1', responseFormat: 'json_object' })).resolves.toMatchObject({ score: 100 });
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(fetchMock.mock.calls[1][0]).toBe('https://provider.example/v1/chat/completions');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].content).toContain('Return a JSON object');
    expect(body.messages[0].content).toContain(JSON.stringify(schema));
    fetchMock.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify({ criteria: [{ ...supported, evidence: 'invented' }] }) } }] }));
    await expect(matchJob({ key: 'test-key', model: 'test-model', job, resume, responseFormat: 'json_object' })).resolves.toMatchObject({ score: null, criteria: [{ requirement: 'TypeScript', status: 'unclear', evidence: '', evidenceIssue: 'unverified_provider_quote' }] });
    fetchMock.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify({ criteria: [supported], extra: true }) } }] }));
    await expect(matchJob({ key: 'test-key', model: 'test-model', job, resume, responseFormat: 'json_object' })).rejects.toThrow('invalid');
  });
  it('marks fabricated provider evidence unclear while keeping grounded criteria', async () => {
    const criteria = [supported, { requirement: 'SQL', status: 'partial', evidence: 'A paraphrased database achievement' }, { requirement: 'Requires', status: 'partial', evidence: 'typescript services' }];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: JSON.stringify({ criteria }) } }] })));
    const result = await matchJob({ key: 'test-key', model: 'test-model', job, resume });
    expect(result).toEqual({ score: 100, criteria: [supported, { requirement: 'SQL', status: 'unclear', evidence: '', evidenceIssue: 'unverified_provider_quote' }, { requirement: 'Requires', status: 'unclear', evidence: '', evidenceIssue: 'unverified_provider_quote' }], unverifiedEvidence: [{ requirement: 'SQL', quote: 'A paraphrased database achievement' }, { requirement: 'Requires', quote: 'typescript services' }] });
    expect(JSON.stringify(result.criteria)).not.toContain('paraphrased');
    expect(() => validateMatch({ criteria }, job, resume)).toThrow();
  });
  it('retains an empty unverified quote only for the current browser result', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: JSON.stringify({ criteria: [{ ...supported, evidence: '' }] }) } }] })));
    const result = await matchJob({ key: 'test-key', model: 'test-model', job, resume });
    expect(result.unverifiedEvidence).toEqual([{ requirement: 'TypeScript', quote: '' }]);
    expect(result.criteria[0]).toMatchObject({ status: 'unclear', evidence: '' });
  });
  it('logs only safe diagnostic categories for invalid responses', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const envelope = (content: string) => JSON.stringify({ choices: [{ message: { content } }] });
    const cases = [
      ['private response', 'response_json'],
      [JSON.stringify({ secret: 'private response' }), 'response_envelope'],
      [envelope('private response'), 'analysis_json'],
      [envelope(JSON.stringify({ criteria: [], secret: 'private response' })), 'analysis_schema'],
      [envelope(JSON.stringify({ criteria: [{ ...supported, requirement: 'private response' }] })), 'job_quote_mismatch'],
      [envelope(JSON.stringify({ criteria: [supported, supported] })), 'duplicate_requirement'],
      [envelope(JSON.stringify({ criteria: [{ ...supported, evidenceIssue: 'unverified_provider_quote' }] })), 'analysis_schema'],
      [envelope(JSON.stringify({ criteria: [{ ...supported, status: 'not_found' }] })), 'unexpected_cv_evidence'],
    ];
    for (const [body, reason] of cases) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
      await expect(matchJob({ key: 'private key', model: 'test-model', job, resume })).rejects.toMatchObject({ code: 'invalid_response', diagnostic: reason });
      expect(warning).toHaveBeenLastCalledWith('[CV match] Invalid provider response', { reason });
    }
    expect(JSON.stringify(warning.mock.calls)).not.toMatch(/private|TypeScript|SQL/);
  });
  it('handles network and provider errors without exposing response bodies', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(new Response('secret body', { status: 401 })));
    await expect(matchJob({ key: 'test-key', model: 'test-model', job, resume })).rejects.toThrow('network');
    await expect(matchJob({ key: 'test-key', model: 'test-model', job, resume })).rejects.toThrow('HTTP 401');
  });
  it('rejects oversized responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x'.repeat(65537))));
    await expect(matchJob({ key: 'test-key', model: 'test-model', job, resume })).rejects.toThrow('too large');
  });
  it('sends task metadata and criteria but never source text, key, or client score', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ id: 'task_12345678' }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ status: 'completed', score: 100 }))
      .mockResolvedValueOnce(Response.json({ data: [] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    await createMatchTask({ jobId: 'job_12345678', resumeId: 'resume_12345678', resumeVersionId: 'version_12345678', model: 'model', consent: true });
    await updateMatchTask('task_12345678', { result: { criteria: [supported] } });
    await expect(listMatchTasks()).resolves.toEqual([]);
    await deleteMatchTask('task_12345678');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ jobId: 'job_12345678', resumeId: 'resume_12345678', resumeVersionId: 'version_12345678', model: 'model', consent: true });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ result: { criteria: [supported] } });
    expect(fetchMock.mock.calls[3][1].method).toBe('DELETE');
  });
});
