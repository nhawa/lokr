import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  activateAIConnection, activeAIConnection, addAIConnection, aiConnectionsStorageKey, apiConnectionRequest,
  clearAIConnectionStorage, defaultBaseURLs, defaultOpenAIModel, deleteAIConnection, ensureAIConnectionState,
  getActiveAIConnection, getAIConnectionState, invalidConnectionsMessage, setAIConnectionTestStatus,
  toCustomAIConnection, updateAIConnection, type APIConnection,
} from './store';

let values = new Map<string, string>();
let storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
  removeItem: (key: string) => { values.delete(key); },
};

function useBrowser(storageValues = new Map<string, string>(), fetchMock = vi.fn()): typeof fetch {
  values = storageValues;
  storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  vi.stubGlobal('window', { localStorage: storage, location: { origin: 'https://lokr.example' } });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock as unknown as typeof fetch;
}

const legacyCustom = { baseURL: 'https://provider.example/v1', model: 'vendor/model', apiKey: 'synthetic-custom-key' };

afterEach(() => {
  values.clear();
  vi.unstubAllGlobals();
});

describe('browser-local AI connections migration', () => {
  it('migrates legacy OpenAI, custom, and CLI settings with custom precedence and clears legacy keys', async () => {
    const store = new Map<string, string>([
      ['lokr.ai.openai.api-key', 'synthetic-openai-key'],
      ['lokr.ai.custom.connection', JSON.stringify({ ...legacyCustom, baseURL: defaultBaseURLs.openrouter })],
      ['lokr.cli-provider', 'codex'],
    ]);
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'connection_1', kind: 'api', provider: 'openai', model: 'gpt-4.1-mini', isDefault: true, lastTestedAt: null, lastTestStatus: null }] }));
    useBrowser(store, fetchMock);

    const state = await ensureAIConnectionState();

    expect(state.connections.map(item => item.kind === 'api' ? `${item.kind}:${item.provider}:${item.model}` : `${item.kind}:${item.provider}`))
      .toEqual(['api:openrouter:vendor/model', 'api:openai:gpt-4.1-mini', 'cli:codex']);
    expect(activeAIConnection(state)?.kind === 'api' && activeAIConnection(state)?.provider).toBe('openrouter');
    expect(values.get('lokr.ai.openai.api-key')).toBeUndefined();
    expect(values.get('lokr.ai.custom.connection')).toBeUndefined();
    expect(values.get('lokr.cli-provider')).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/ai-connections');
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('synthetic-openai-key');
    expect(values.get(aiConnectionsStorageKey)).toContain('synthetic-openai-key');
  });

  it.each([
    [{ ...legacyCustom, responseFormat: 'json_object' }, '9router'],
    [{ ...legacyCustom, baseURL: defaultBaseURLs.openrouter }, 'openrouter'],
    [legacyCustom, 'custom'],
  ] as const)('classifies legacy custom settings as %s', async (custom, provider) => {
    const store = new Map<string, string>([['lokr.ai.custom.connection', JSON.stringify(custom)]]);
    useBrowser(store);

    const state = await ensureAIConnectionState();

    expect(state.connections).toHaveLength(1);
    const connection = state.connections[0] as APIConnection;
    expect(connection.provider).toBe(provider);
    expect(connection.responseFormat).toBe(provider === '9router' ? 'json_object' : undefined);
    expect(state.activeId).toBe(connection.id);
  });

  it('activates a migrated CLI connection when no BYOK connection exists', async () => {
    useBrowser(new Map([['lokr.cli-provider', 'codex']]));

    const state = await ensureAIConnectionState();

    expect(state.connections).toEqual([expect.objectContaining({ kind: 'cli', provider: 'codex', name: 'Codex' })]);
    expect(activeAIConnection(state)?.kind).toBe('cli');
  });

  it('starts empty without network access when no legacy settings exist', async () => {
    const fetchMock = useBrowser(new Map());

    const state = await ensureAIConnectionState();

    expect(state).toEqual({ activeId: null, connections: [] });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(values.get(aiConnectionsStorageKey)).toBe(JSON.stringify(state));
  });

  it('uses the default OpenAI model when server metadata has no model', async () => {
    const store = new Map<string, string>([['lokr.ai.openai.api-key', 'synthetic-openai-key']]);
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ data: [] }));
    useBrowser(store, fetchMock);

    const state = await ensureAIConnectionState();

    expect(state.connections[0]).toMatchObject({ kind: 'api', provider: 'openai', model: defaultOpenAIModel });
  });

  it('keeps legacy keys when server metadata migration fails', async () => {
    const store = new Map<string, string>([['lokr.ai.openai.api-key', 'synthetic-openai-key']]);
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    useBrowser(store, fetchMock);

    await expect(ensureAIConnectionState()).rejects.toThrow('Could not load the saved OpenAI metadata');
    expect(values.get('lokr.ai.openai.api-key')).toBe('synthetic-openai-key');
    expect(values.get(aiConnectionsStorageKey)).toBeUndefined();

    fetchMock.mockResolvedValue(Response.json({ data: [{ id: 'connection_1', kind: 'api', provider: 'openai', model: 'gpt-4.1-mini', isDefault: true, lastTestedAt: null, lastTestStatus: null }] }));
    const retried = await ensureAIConnectionState();
    expect(retried.connections).toHaveLength(1);
    expect(values.get('lokr.ai.openai.api-key')).toBeUndefined();
  });

  it('fails closed for invalid stored connections and supports clearing them', async () => {
    useBrowser(new Map([[aiConnectionsStorageKey, JSON.stringify({ activeId: 'missing', connections: [] })]]));

    await expect(ensureAIConnectionState()).rejects.toThrow(invalidConnectionsMessage);
    expect(() => getAIConnectionState()).toThrow(invalidConnectionsMessage);

    clearAIConnectionStorage();
    expect(values.get(aiConnectionsStorageKey)).toBeUndefined();
    expect(await ensureAIConnectionState()).toEqual({ activeId: null, connections: [] });
  });

  it.each([
    { activeId: null, connections: [{ id: 'one', kind: 'api', provider: 'openai', name: 'OpenAI', baseURL: 'https://evil.example/v1', model: 'gpt-4.1-mini', apiKey: 'key', lastTestStatus: null }] },
    { activeId: null, connections: [{ id: 'one', kind: 'api', provider: '9router', name: '9Router', baseURL: 'https://router.example/v1', model: 'cx/gpt-6-luna', apiKey: 'key', lastTestStatus: null }] },
    { activeId: null, connections: [{ id: 'one', kind: 'cli', provider: 'claude', name: 'Claude' }] },
    { activeId: null, connections: [
      { id: 'one', kind: 'cli', provider: 'codex', name: 'One' },
      { id: 'one', kind: 'cli', provider: 'codex', name: 'Two' },
    ] },
  ])('fails closed for tampered saved entries', async (raw) => {
    useBrowser(new Map([[aiConnectionsStorageKey, JSON.stringify(raw)]]));
    await expect(ensureAIConnectionState()).rejects.toThrow(invalidConnectionsMessage);
  });
});

describe('browser-local AI connections list', () => {
  it('adds inactive connections, updates, activates one, tests, and deletes browser-locally', async () => {
    const fetchMock = useBrowser(new Map());
    await ensureAIConnectionState();
    let state = getAIConnectionState();

    state = addAIConnection({ kind: 'api', provider: 'openai', name: '  Work OpenAI  ', model: 'gpt-4.1-mini', apiKey: 'synthetic-openai-key' });
    expect(state.activeId).toBeNull();
    const openAI = state.connections[0] as APIConnection;
    expect(openAI).toMatchObject({
      kind: 'api', provider: 'openai', name: 'Work OpenAI', baseURL: defaultBaseURLs.openai,
      model: 'gpt-4.1-mini', apiKey: 'synthetic-openai-key', lastTestStatus: null,
    });

    state = addAIConnection({ kind: 'api', provider: 'custom', name: 'Work OpenAI', baseURL: 'https://provider.example/v1/', model: 'vendor/model', apiKey: 'synthetic-custom-key' });
    const custom = state.connections[1] as APIConnection;
    expect(custom).toMatchObject({ provider: 'custom', baseURL: 'https://provider.example/v1', name: 'Work OpenAI' });
    expect(custom.responseFormat).toBeUndefined();

    state = addAIConnection({ kind: 'api', provider: '9router', name: 'Router', baseURL: 'https://router.example/v1', model: 'cx/gpt-6-luna', apiKey: 'synthetic-router-key' });
    const router = state.connections[2] as APIConnection;
    expect(router.responseFormat).toBe('json_object');

    state = addAIConnection({ kind: 'cli', provider: 'codex', name: 'Local Codex' });
    expect(state.connections[3]).toMatchObject({ kind: 'cli', provider: 'codex', name: 'Local Codex' });

    state = activateAIConnection(openAI.id);
    expect(state.activeId).toBe(openAI.id);
    state = activateAIConnection(custom.id);
    expect(state.activeId).toBe(custom.id);
    expect(getActiveAIConnection()?.id).toBe(custom.id);

    state = setAIConnectionTestStatus(custom.id, 'succeeded');
    expect((state.connections[1] as APIConnection).lastTestStatus).toBe('succeeded');
    state = updateAIConnection(custom.id, { kind: 'api', provider: 'custom', name: 'Renamed', baseURL: 'https://provider.example/v1', model: 'vendor/model:latest', apiKey: '' });
    expect(state.connections[1]).toMatchObject({
      id: custom.id, name: 'Renamed', model: 'vendor/model:latest', apiKey: 'synthetic-custom-key', lastTestStatus: null,
    });
    expect(state.activeId).toBe(custom.id);

    state = updateAIConnection(custom.id, { kind: 'api', provider: 'custom', name: 'Renamed', baseURL: 'https://provider.example/v1', model: 'vendor/model:latest', apiKey: 'synthetic-new-key' });
    expect((state.connections[1] as APIConnection).apiKey).toBe('synthetic-new-key');

    state = updateAIConnection(openAI.id, { kind: 'api', provider: 'openai', name: 'Renamed AI', model: 'gpt-4.1', apiKey: undefined });
    expect(state.connections[0]).toMatchObject({ name: 'Renamed AI', model: 'gpt-4.1', apiKey: 'synthetic-openai-key', baseURL: defaultBaseURLs.openai });

    state = deleteAIConnection(custom.id);
    expect(state.activeId).toBeNull();
    expect(state.connections.map(item => item.id)).not.toContain(custom.id);
    expect(activeAIConnection(state)).toBeNull();

    expect(() => updateAIConnection(openAI.id, { kind: 'api', provider: 'openrouter', name: 'No', model: 'model', apiKey: '' })).toThrow('cannot be changed');
    expect(() => updateAIConnection(openAI.id, { kind: 'cli', provider: 'codex', name: 'No' })).toThrow('cannot be changed');
    expect(() => addAIConnection({ kind: 'api', provider: 'openai', name: ' ', model: 'gpt-4.1-mini', apiKey: 'key' })).toThrow('connection name');
    expect(() => addAIConnection({ kind: 'api', provider: 'openai', name: 'No key', model: 'gpt-4.1-mini', apiKey: '' })).toThrow('valid API key');
    expect(() => addAIConnection({ kind: 'api', provider: 'custom', name: 'Bad URL', baseURL: 'http://remote.example/v1', model: 'model', apiKey: 'key' })).toThrow();
    expect(() => deleteAIConnection('missing')).toThrow('not found');
    expect(() => activateAIConnection('missing')).toThrow('not found');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps API keys out of server requests and shapes provider request fields', async () => {
    useBrowser(new Map());
    await ensureAIConnectionState();
    let state = addAIConnection({ kind: 'api', provider: 'openai', name: 'OpenAI', model: 'gpt-4.1-mini', apiKey: 'synthetic-openai-key' });
    const openAI = state.connections[0] as APIConnection;
    expect(apiConnectionRequest(openAI)).toEqual({ key: 'synthetic-openai-key', model: 'gpt-4.1-mini' });
    expect(toCustomAIConnection(openAI)).toEqual({ baseURL: defaultBaseURLs.openai, model: 'gpt-4.1-mini', apiKey: 'synthetic-openai-key' });

    state = addAIConnection({ kind: 'api', provider: '9router', name: 'Router', baseURL: 'https://router.example/v1', model: 'cx/gpt-6-luna', apiKey: 'synthetic-router-key' });
    const router = state.connections[1] as APIConnection;
    expect(apiConnectionRequest(router)).toEqual({
      key: 'synthetic-router-key', model: 'cx/gpt-6-luna', baseURL: 'https://router.example/v1', responseFormat: 'json_object',
    });
    expect(toCustomAIConnection(router)).toEqual({
      baseURL: 'https://router.example/v1', model: 'cx/gpt-6-luna', apiKey: 'synthetic-router-key', responseFormat: 'json_object',
    });
  });
});
