import { afterEach, describe, expect, it, vi } from 'vitest';

import { getStoredOpenAIKey, listAIConnections, saveOpenAIConnection, testAIConnection } from './client';

const values = new Map<string, string>();
const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };

afterEach(() => {
  values.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('AI connection browser client', () => {
  it('returns only server-safe connection metadata', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'connection_1', kind: 'api', provider: 'openai', model: 'gpt-4.1-mini', isDefault: true, lastTestedAt: null, lastTestStatus: null }] }));
    vi.stubGlobal('fetch', fetchMock);

    const connections = await listAIConnections();

    expect(connections[0]).not.toHaveProperty('apiKey');
    expect(connections[0]).not.toHaveProperty('secretRef');
    expect(connections[0]).not.toHaveProperty('hasSecret');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/ai-connections');
  });

  it('keeps a key in browser storage and sends only metadata to the server', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: 'connection_1', kind: 'api', provider: 'openai', model: 'gpt-4.1-mini', isDefault: true, lastTestedAt: null, lastTestStatus: null }));
    vi.stubGlobal('fetch', fetchMock);

    await saveOpenAIConnection({ model: 'gpt-4.1-mini', apiKey: 'sk-test-secret', privacyConsent: true });

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe('PUT');
    expect(new Headers(init.headers).get('x-lokr-owner-id')).toBeNull();
    expect(init.body).toBe(JSON.stringify({ provider: 'openai', model: 'gpt-4.1-mini' }));
    expect(init.body).not.toContain('sk-test-secret');
    expect(getStoredOpenAIKey()).toBe('sk-test-secret');
  });

  it('tests the saved model directly with OpenAI without sending document data', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    storage.setItem('lokr.ai.openai.api-key', 'sk-test-secret');
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: 'gpt-4.1-mini' }));
    vi.stubGlobal('fetch', fetchMock);

    await testAIConnection('gpt-4.1-mini');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/models/gpt-4.1-mini');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer sk-test-secret');
    expect(init.body).toBeUndefined();
    expect(init.credentials).toBe('omit');
  });

  it('does not call OpenAI without a locally saved key', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(testAIConnection('gpt-4.1-mini')).rejects.toThrow('No OpenAI API key is saved');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never exposes provider or network error details', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    storage.setItem('lokr.ai.openai.api-key', 'sk-test-secret');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('sk-test-secret', { status: 401 }))
      .mockRejectedValueOnce(new Error('sk-test-secret'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(testAIConnection('gpt-4.1-mini')).rejects.toThrow('OpenAI rejected the API key.');
    await expect(testAIConnection('gpt-4.1-mini')).rejects.toThrow('Could not reach OpenAI from this browser');
  });

  it('aborts a stalled provider request after the timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { localStorage: storage });
    storage.setItem('lokr.ai.openai.api-key', 'sk-test-secret');
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
      const { promise, reject } = Promise.withResolvers<Response>();
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      return promise;
    }));

    const result = expect(testAIConnection('gpt-4.1-mini')).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(15_000);
    await result;
  });
});
