import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInterviewSession, generateInterview, validateInterview } from './client';

const question = { question: 'Describe your work', rationale: 'Relevant experience', talkingPoints: ['Describe the work'], answerStructure: 'Situation and result', jobEvidence: 'Build systems', cvEvidence: 'Built systems' };
const result = { questions: [question] };
afterEach(() => vi.unstubAllGlobals());

describe('interview preparation', () => {
  it('rejects fabricated evidence and malformed or oversized results', () => {
    expect(validateInterview(result, 'Build systems daily', 'Built systems before')).toEqual(result);
    expect(() => validateInterview(result, 'Different job', 'Built systems before')).toThrow();
    expect(() => validateInterview(result, 'Build systems daily', 'Different CV')).toThrow();
    expect(() => validateInterview({ questions: Array(13).fill(question) }, 'Build systems', 'Built systems')).toThrow();
    expect(() => validateInterview({ questions: [{ ...question, talkingPoints: Array(7).fill('point') }] }, 'Build systems', 'Built systems')).toThrow();
  });

  it('sends sources and key only to OpenAI, never in session persistence', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'session' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const generated = await generateInterview({ key: 'synthetic-key', model: 'synthetic-model', job: 'Build systems daily', cv: 'Built systems before' });
    await createInterviewSession({ applicationId: 'app-12345678', model: 'synthetic-model', consent: true, result: generated });
    const provider = fetchMock.mock.calls[0];
    const server = fetchMock.mock.calls[1];
    expect(provider[0]).toBe('https://api.openai.com/v1/chat/completions');
    expect(provider[1].credentials).toBe('omit');
    expect(provider[1].headers.Authorization).toBe('Bearer synthetic-key');
    expect(JSON.parse(provider[1].body).response_format).toMatchObject({ type: 'json_schema', json_schema: { name: 'interview_preparation', strict: true } });
    expect(server[0]).toBe('/api/v1/interview-sessions');
    expect(server[1].body).not.toContain('synthetic-key');
    expect(server[1].body).not.toContain('Build systems daily');
    expect(server[1].body).not.toContain('Built systems before');
  });

  it('sends the exact schema in the system prompt for JSON object mode and rejects ungrounded output', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] }));
    vi.stubGlobal('fetch', fetchMock);
    const input = { key: 'synthetic-key', model: 'synthetic-model', responseFormat: 'json_object' as const, job: 'Build systems daily', cv: 'Built systems before' };
    expect(await generateInterview(input)).toEqual(result);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].content).toContain('Return a JSON object');
    expect(JSON.parse(body.messages[0].content.split('JSON Schema exactly: ')[1])).toEqual({
      type: 'object', additionalProperties: false, required: ['questions'], properties: {
        questions: { type: 'array', items: { type: 'object', additionalProperties: false,
          required: ['question', 'rationale', 'talkingPoints', 'answerStructure', 'jobEvidence', 'cvEvidence'], properties: {
            question: { type: 'string' }, rationale: { type: 'string' }, talkingPoints: { type: 'array', items: { type: 'string' } },
            answerStructure: { type: 'string' }, jobEvidence: { type: 'string' }, cvEvidence: { type: 'string' },
          } } },
      },
    });
    await expect(generateInterview({ ...input, job: 'Other job' })).rejects.toThrow('invalid or ungrounded');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses the custom destination without redirects and rejects ungrounded output without fallback', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(generateInterview({ key: 'synthetic-key', model: 'vendor/model:v2', baseURL: 'https://provider.example/v1', job: 'Other job', cv: 'Built systems before' })).rejects.toThrow('invalid or ungrounded');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://provider.example/v1/chat/completions');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'error', credentials: 'omit', headers: { Authorization: 'Bearer synthetic-key' } });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).model).toBe('vendor/model:v2');
  });
});
