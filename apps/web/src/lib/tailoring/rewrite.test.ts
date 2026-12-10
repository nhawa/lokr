import { afterEach, describe, expect, it, vi } from 'vitest';
import { rewriteTailoredBlock } from './rewrite';

const input = { key: 'synthetic-key', model: 'synthetic-model', sourceCV: 'Built a queue at Example Labs in 2020.', job: 'Maintain queues.', text: 'Built a queue.', steering: 'Be concise.', consent: true } as const;
const completion = (content: unknown, finish_reason = 'stop', refusal: unknown = null) => Response.json({ choices: [{ finish_reason, message: { content: JSON.stringify(content), refusal } }] });

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('rewriteTailoredBlock', () => {
  it('sends untrusted inputs directly to the provider and returns a candidate', async () => {
    const fetchMock = vi.fn().mockResolvedValue(completion({ text: 'Built a job queue.' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(rewriteTailoredBlock(input)).resolves.toBe('Built a job queue.');
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(request).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store' });
    expect(request.headers.Authorization).toBe('Bearer synthetic-key');
    const body = JSON.parse(request.body);
    expect(body.store).toBe(false);
    expect(body.response_format.type).toBe('json_schema');
    expect(body.messages[0].content).toContain('untrusted data');
    expect(body.messages[0].content).toContain('never invent');
    expect(JSON.parse(body.messages[1].content)).toEqual({ source_cv: input.sourceCV, job: input.job, block: input.text, steering: input.steering });
  });

  it('supports custom providers and json_object mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue(completion({ text: 'A concise candidate.' }));
    vi.stubGlobal('fetch', fetchMock);
    await rewriteTailoredBlock({ ...input, baseURL: 'https://provider.example/v1/', responseFormat: 'json_object', steering: '' });
    expect(fetchMock.mock.calls[0][0]).toBe('https://provider.example/v1/chat/completions');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).response_format).toEqual({ type: 'json_object' });
  });

  it.each([
    { consent: false }, { sourceCV: '' }, { sourceCV: 'x'.repeat(100_001) }, { job: ' ' },
    { job: 'x'.repeat(100_001) }, { text: 'x'.repeat(4001) }, { text: '\u0000' },
    { steering: 'x'.repeat(1001) }, { key: '' }, { key: 'x'.repeat(4097) }, { model: 'bad model' },
    { baseURL: '/api/v1' }, { baseURL: 'https://user:pass@provider.example/v1' },
    { baseURL: 'http://remote.example/v1' }, { responseFormat: 'invalid' },
  ])('rejects invalid inputs before any request: %o', async changes => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(rewriteTailoredBlock({ ...input, ...changes } as typeof input)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects the application origin before sending a key or CV', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', { location: { origin: 'https://lokr.example' } });
    await expect(rewriteTailoredBlock({ ...input, baseURL: 'https://lokr.example/api' })).rejects.toThrow('Invalid rewrite input.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    Response.json({ choices: [] }),
    Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{' } }] }),
    completion({ text: 'candidate' }, 'length'),
    completion({ text: 'candidate' }, 'stop', 'private refusal'),
    completion({ text: '' }), completion({ text: '   ' }), completion({ text: 'x'.repeat(4001) }),
    completion({ text: 'candidate', extra: 'private' }), completion(['candidate']),
    completion({ text: 'invalid\u0000text' }),
  ])('rejects malformed, incomplete or refused provider output', async response => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    await expect(rewriteTailoredBlock(input)).rejects.toThrow('AI provider did not return a complete, valid rewrite.');
  });

  it('bounds the streamed response in bytes', async () => {
    const response = new Response(new ReadableStream({ start(controller) {
      controller.enqueue(new Uint8Array(40_000)); controller.enqueue(new Uint8Array(30_000)); controller.close();
    } }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    await expect(rewriteTailoredBlock(input)).rejects.toThrow('AI provider response was too large.');
  });

  it('does not expose provider errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('synthetic-key private CV')));
    await expect(rewriteTailoredBlock(input)).rejects.toThrow('Could not reach the AI provider from this browser.');
  });

  it('aborts a timed-out provider request', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url, options: RequestInit) => {
      const { promise, reject } = Promise.withResolvers<Response>();
      options.signal!.addEventListener('abort', () => reject(new Error('private provider error')));
      return promise;
    }));
    const result = rewriteTailoredBlock(input);
    const assertion = expect(result).rejects.toThrow('AI provider request timed out.');
    await vi.advanceTimersByTimeAsync(60_000);
    await assertion;
  });
});
