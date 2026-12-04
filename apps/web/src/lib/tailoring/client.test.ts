import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTailoredDraft, exportTailoredDraft, generateTailoredDraft, reviewTailoredDraft, saveTailoredDraft } from './client';

const input = { key: 'synthetic-key', model: 'synthetic-model', job: 'Maintain the sample job queue', cv: 'Built a prototype queue for a demo.', consent: true } as const;
const supported = { text: 'Built a prototype job queue.', evidence: 'Built a prototype queue' };
const unverified = { text: 'Led a team of five.', evidence: 'led a team of five' };

function providerOutput(blocks: unknown, finishReason = 'stop') {
  return Response.json({ choices: [{ finish_reason: finishReason, message: { content: JSON.stringify({ blocks }) } }] });
}

afterEach(() => vi.unstubAllGlobals());

describe('tailored CV generation', () => {
  it('requires consent before making a provider request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(generateTailoredDraft({ ...input, consent: false as unknown as true })).rejects.toThrow('Consent is required');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the key and full source text out of draft persistence and drops fabricated quotes', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(providerOutput([supported, unverified]))
      .mockResolvedValueOnce(Response.json({ id: 'draft-123' }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const generated = await generateTailoredDraft(input);
    expect(generated).toEqual([supported, { text: unverified.text, evidence: null }]);

    const fields = { jobId: 'job-12345', resumeId: 'resume-12345', resumeVersionId: 'version-12345', sourceRevision: 'revision-12345', model: input.model, consent: true, blocks: generated } as const;
    const contaminated = { ...fields, apiKey: input.key, sourceText: input.cv, description: input.job };
    await createTailoredDraft(contaminated);
    const [provider, api] = fetchMock.mock.calls;
    expect(provider[0]).toBe('https://api.openai.com/v1/chat/completions');
    expect(provider[1]).toMatchObject({ credentials: 'omit', headers: { Authorization: `Bearer ${input.key}` } });
    expect(JSON.parse(provider[1].body).response_format).toMatchObject({ type: 'json_schema', json_schema: { name: 'tailored_cv', strict: true } });
    expect(JSON.parse(JSON.parse(provider[1].body).messages[1].content)).toEqual({ job_description: input.job, cv: input.cv });
    expect(api[0]).toBe('/api/v1/tailored-cvs');
    expect(api[1].headers).not.toHaveProperty('Authorization');
    expect(JSON.parse(api[1].body)).toEqual(fields);
  });

  it('sends the exact schema in the system prompt for JSON object mode and validates output', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(providerOutput([supported, unverified])).mockResolvedValueOnce(providerOutput([{ text: '', evidence: null }]));
    vi.stubGlobal('fetch', fetchMock);
    const generated = await generateTailoredDraft({ ...input, responseFormat: 'json_object' });
    expect(generated).toEqual([supported, { text: unverified.text, evidence: null }]);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].content).toContain('Return a JSON object');
    expect(JSON.parse(body.messages[0].content.split('JSON Schema exactly: ')[1])).toEqual({
      type: 'object', additionalProperties: false, required: ['blocks'], properties: {
        blocks: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'evidence'], properties: {
          text: { type: 'string' }, evidence: { type: ['string', 'null'] },
        } } },
      },
    });
    await expect(generateTailoredDraft({ ...input, responseFormat: 'json_object' })).rejects.toThrow('complete, valid CV draft');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('sends a custom request directly without redirects and rejects invalid output without fallback', async () => {
    const fetchMock = vi.fn().mockResolvedValue(providerOutput([{ text: '', evidence: null }]));
    vi.stubGlobal('fetch', fetchMock);
    await expect(generateTailoredDraft({ ...input, baseURL: 'https://provider.example/v1', model: 'vendor/model:v2' })).rejects.toThrow('complete, valid CV draft');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://provider.example/v1/chat/completions');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'error', credentials: 'omit', headers: { Authorization: 'Bearer synthetic-key' } });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).model).toBe('vendor/model:v2');
  });

  it('rejects an incomplete response even if its structured body is valid', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(providerOutput([supported], 'length')));
    await expect(generateTailoredDraft(input)).rejects.toThrow('complete, valid CV draft');
  });

  it.each([
    Array(51).fill(supported),
    Array(26).fill({ text: 'x'.repeat(4000), evidence: null }),
    [{ ...supported, evidence: 'x'.repeat(2001) }],
  ].map(blocks => [blocks] as const))('rejects a draft outside the shared output limits', async blocks => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(providerOutput(blocks)));
    await expect(generateTailoredDraft(input)).rejects.toThrow('complete, valid CV draft');
  });

  it('stops reading an oversized provider response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(' '.repeat(512 * 1024 + 1))));
    await expect(generateTailoredDraft(input)).rejects.toThrow('response was too large');
  });
});

describe('tailored CV revisions', () => {
  it('uses exact saved revisions for edit, review, and export without sending replacement evidence', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ revision: 'after-save' }))
      .mockResolvedValueOnce(Response.json({ revision: 'after-review' }))
      .mockResolvedValueOnce(new Response('%PDF-1.4', { headers: { 'Content-Type': 'application/pdf' } }));
    vi.stubGlobal('fetch', fetchMock);
    const saved = await saveTailoredDraft('draft-id', 'original', [supported]);
    const reviewed = await reviewTailoredDraft('draft-id', saved.revision);
    const pdf = await exportTailoredDraft('draft-id', reviewed.revision);
    expect(await pdf.text()).toBe('%PDF-1.4');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ revision: 'original', blocks: [{ text: supported.text }] });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ revision: 'after-save', confirm: true });
    expect(fetchMock.mock.calls[2][0]).toBe('/api/v1/tailored-cvs/draft-id/export?revision=after-review');
  });

  it('surfaces an export conflict instead of returning a downloadable blob', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail: 'Review the latest revision before exporting.' }, { status: 409 })));
    await expect(exportTailoredDraft('draft-id', 'stale')).rejects.toThrow('Review the latest revision before exporting.');
  });
});
