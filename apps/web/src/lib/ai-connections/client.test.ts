import { afterEach, describe, expect, it, vi } from 'vitest';

import * as client from './client';
import { listAIConnections, testOpenAIConnection } from './client';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('AI connection server metadata client', () => {
  it('reads only server-safe OpenAI metadata for legacy migration', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'connection_1', kind: 'api', provider: 'openai', model: 'gpt-4.1-mini', isDefault: true, lastTestedAt: null, lastTestStatus: null }] }));
    vi.stubGlobal('fetch', fetchMock);

    const connections = await listAIConnections();

    expect(connections[0]).not.toHaveProperty('apiKey');
    expect(connections[0]).not.toHaveProperty('secretRef');
    expect(connections[0]).not.toHaveProperty('hasSecret');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/ai-connections');
  });

  it('exposes no client write helper', () => {
    expect('saveOpenAIConnection' in client).toBe(false);
  });

  it('tests the saved model directly with OpenAI without sending document data', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: 'gpt-4.1-mini' }));
    vi.stubGlobal('fetch', fetchMock);

    await testOpenAIConnection({ model: 'gpt-4.1-mini', apiKey: 'sk-test-secret' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/models/gpt-4.1-mini');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer sk-test-secret');
    expect(init.body).toBeUndefined();
    expect(init.credentials).toBe('omit');
  });

  it('does not call OpenAI without a key', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(testOpenAIConnection({ model: 'gpt-4.1-mini', apiKey: '  ' })).rejects.toThrow('No OpenAI API key is saved');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never exposes provider or network error details', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('sk-test-secret', { status: 401 }))
      .mockRejectedValueOnce(new Error('sk-test-secret'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(testOpenAIConnection({ model: 'gpt-4.1-mini', apiKey: 'sk-test-secret' })).rejects.toThrow('OpenAI rejected the API key.');
    await expect(testOpenAIConnection({ model: 'gpt-4.1-mini', apiKey: 'sk-test-secret' })).rejects.toThrow('Could not reach OpenAI from this browser');
  });

  it('aborts a stalled provider request after the timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
      const { promise, reject } = Promise.withResolvers<Response>();
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      return promise;
    }));

    const result = expect(testOpenAIConnection({ model: 'gpt-4.1-mini', apiKey: 'sk-test-secret' })).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(15_000);
    await result;
  });
});
