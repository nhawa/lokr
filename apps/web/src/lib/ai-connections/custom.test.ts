import { afterEach, describe, expect, it, vi } from 'vitest';

import { deleteCustomAIConnection, getCustomAIConnection, saveCustomAIConnection, testCustomAIConnection, validateCustomAIConnection } from './custom';

const values = new Map<string, string>();
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
  removeItem: (key: string) => { values.delete(key); },
};
const connection = { baseURL: 'https://provider.example/v1/', model: 'vendor/model:latest', apiKey: 'synthetic-key' };

afterEach(() => {
  values.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('custom AI connection', () => {
  it('activates and clears a browser-local connection without network calls', () => {
    vi.stubGlobal('window', { localStorage: storage, location: { origin: 'https://lokr.example' } });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(getCustomAIConnection()).toBeNull();
    saveCustomAIConnection(connection);
    expect(getCustomAIConnection()).toEqual({ ...connection, baseURL: 'https://provider.example/v1' });
    deleteCustomAIConnection();
    expect(getCustomAIConnection()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('persists 9router JSON mode and rejects an unknown saved format', () => {
    vi.stubGlobal('window', { localStorage: storage, location: { origin: 'https://lokr.example' } });
    saveCustomAIConnection({ ...connection, model: 'cx/gpt-6-luna', responseFormat: 'json_object' });
    expect(getCustomAIConnection()).toEqual({ ...connection, baseURL: 'https://provider.example/v1', model: 'cx/gpt-6-luna', responseFormat: 'json_object' });
    storage.setItem('lokr.ai.custom.connection', JSON.stringify({ ...connection, responseFormat: 'unexpected' }));
    expect(() => getCustomAIConnection()).toThrow('invalid');
  });

  it('fails closed for malformed or unsafe persisted settings', () => {
    vi.stubGlobal('window', { localStorage: storage, location: { origin: 'https://lokr.example' } });
    storage.setItem('lokr.ai.custom.connection', '{');
    expect(() => getCustomAIConnection()).toThrow('invalid');
    storage.setItem('lokr.ai.custom.connection', JSON.stringify({ ...connection, baseURL: 'http://remote.example/v1' }));
    expect(() => getCustomAIConnection()).toThrow('invalid');
    storage.setItem('lokr.ai.custom.connection', '');
    expect(() => getCustomAIConnection()).toThrow('invalid');
    deleteCustomAIConnection();
    expect(getCustomAIConnection()).toBeNull();
  });

  it.each(['http://remote.example/v1', 'http://127.1/v1', 'http://localhost.example/v1', 'https://user:pass@provider.example/v1', 'https://provider.example/v1?', 'https://provider.example/v1#', 'https://lokr.example/api', 'ftp://provider.example/v1'])('rejects unsafe endpoint %s', (baseURL) => {
    vi.stubGlobal('window', { localStorage: storage, location: { origin: 'https://lokr.example' } });
    expect(() => validateCustomAIConnection({ ...connection, baseURL })).toThrow();
  });

  it.each(['http://localhost:1234/v1/', 'http://127.0.0.1:1234/v1/', 'http://[::1]:1234/v1/'])('permits literal loopback endpoint %s', (baseURL) => {
    expect(validateCustomAIConnection({ ...connection, baseURL }).baseURL).toBe(baseURL.slice(0, -1));
  });

  it('rejects model identifiers that cannot be saved with AI results', () => {
    for (const model of ['', 'x'.repeat(201), 'model\nname', 'model name', '-model']) expect(() => validateCustomAIConnection({ ...connection, model })).toThrow();
  });

  it('tests a 9router JSON-object completion without sending CV or job data', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: '{"ok":true}' } }] }));
    vi.stubGlobal('fetch', fetchMock);
    await testCustomAIConnection({ ...connection, model: 'cx/gpt-6-luna', responseFormat: 'json_object' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(url).toBe('https://provider.example/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      model: 'cx/gpt-6-luna',
      messages: [{ role: 'user', content: 'Return a JSON object with boolean field ok set to true.' }],
      response_format: { type: 'json_object' },
    });
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('error');
  });

  it('rejects invalid 9router JSON-object output without exposing response content', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'not-json synthetic-key' } }] }))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '{"ok":false}' } }] }))
      .mockResolvedValueOnce(Response.json({ error: 'synthetic-key' }, { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    for (let i = 0; i < 2; i++) await expect(testCustomAIConnection({ ...connection, responseFormat: 'json_object' })).rejects.toThrow('invalid JSON-object');
    await expect(testCustomAIConnection({ ...connection, responseFormat: 'json_object' })).rejects.toThrow('HTTP 503');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('tests a generic OpenAI-compatible model list without changing its contract', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'vendor/model:latest' }] }));
    vi.stubGlobal('fetch', fetchMock);
    await testCustomAIConnection(connection);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://provider.example/v1/models');
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
  });

  it('does not expose provider errors or accept a non-model response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('synthetic-key', { status: 401 })).mockRejectedValueOnce(new Error('synthetic-key')).mockResolvedValueOnce(Response.json({ error: 'synthetic-key' })));
    await expect(testCustomAIConnection(connection)).rejects.toThrow('rejected');
    await expect(testCustomAIConnection(connection)).rejects.toThrow('Could not reach');
    await expect(testCustomAIConnection(connection)).rejects.toThrow('invalid model list');
  });

  it('aborts stalled tests', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
      const { promise, reject } = Promise.withResolvers<Response>();
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      return promise;
    }));
    const result = expect(testCustomAIConnection(connection)).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(15_000);
    await result;
  });
});
