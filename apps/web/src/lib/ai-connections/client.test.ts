import { afterEach, describe, expect, it, vi } from 'vitest';

import { getStoredOpenAIKey, listAIConnections, saveOpenAIConnection } from './client';

const values = new Map<string, string>();
const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };

afterEach(() => {
  values.clear();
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
    expect(new Headers(init.headers).get('x-lokr-owner-id')).toMatch(/^owner_[a-f0-9]{32}$/);
    expect(init.body).toBe(JSON.stringify({ provider: 'openai', model: 'gpt-4.1-mini' }));
    expect(init.body).not.toContain('sk-test-secret');
    expect(getStoredOpenAIKey()).toBe('sk-test-secret');
  });
});
