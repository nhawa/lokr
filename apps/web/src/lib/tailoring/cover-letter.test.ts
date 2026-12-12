import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateCoverLetter } from './cover-letter';

const input = { connection: { baseURL: 'https://provider.example/v1', model: 'synthetic', apiKey: 'synthetic-key' }, sourceCv: 'Built a queue.', tailoredCv: 'Built a queue.', job: 'Maintain queues.', approach: 'Be concise.', consent: true } as const;
const response = (text: unknown, finish_reason = 'stop', refusal: string | null = null) => Response.json({ choices: [{ finish_reason, message: { content: JSON.stringify(text), refusal } }] });
afterEach(() => vi.unstubAllGlobals());

describe('generateCoverLetter', () => {
  it('sends only consented input to the configured provider using bounded transport', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ text: 'Dear team, I built a queue.' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(generateCoverLetter(input)).resolves.toBe('Dear team, I built a queue.');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://provider.example/v1/chat/completions');
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' });
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ store: false, max_completion_tokens: 4096, response_format: { type: 'json_schema' } });
    expect(JSON.parse(body.messages[1].content)).toEqual({ source_cv: input.sourceCv, tailored_cv: input.tailoredCv, job: input.job, approach: input.approach });
  });
  it.each([{ consent: false }, { sourceCv: '' }, { tailoredCv: 'x'.repeat(100001) }, { job: 'x'.repeat(100001) }, { approach: 'x'.repeat(1001) }, { approach: '\0' }])('rejects invalid input before fetch', async changes => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    await expect(generateCoverLetter({ ...input, ...changes } as typeof input)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([response({ text: '' }), response({ text: 'x'.repeat(4001) }), response({ text: 'letter', extra: 'private' }), response({ text: 'letter' }, 'length'), response({ text: 'letter' }, 'stop', 'private')])('rejects invalid or refused output', async result => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(result));
    await expect(generateCoverLetter(input)).rejects.toThrow('AI provider did not return a complete, valid cover letter.');
  });
  it('rejects oversized output', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x'.repeat(65537))));
    await expect(generateCoverLetter(input)).rejects.toThrow('AI provider response was too large.');
  });
  it('aborts when the caller cancels', async () => {
    vi.stubGlobal('fetch', vi.fn((_url, init: RequestInit) => {
      const { promise, reject } = Promise.withResolvers<Response>();
      init.signal!.addEventListener('abort', () => reject(new Error('private')));
      return promise;
    }));
    const controller = new AbortController();
    const pending = generateCoverLetter({ ...input, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow('AI provider request timed out.');
  });
});
