import { listAIConnections } from './client';
import { validateCustomAIConnection, type CustomAIConnection } from './custom';

export const aiConnectionsStorageKey = 'lokr.ai.connections.v1';
export const aiConnectionsChangedEvent = 'lokr:ai-connections-changed';
const legacyOpenAIKeyStorageKey = 'lokr.ai.openai.api-key';
const legacyCustomStorageKey = 'lokr.ai.custom.connection';
const legacyCLIProviderStorageKey = 'lokr.cli-provider';

export const defaultOpenAIModel = 'gpt-4.1-mini';
export const defaultBaseURLs = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
} as const;

export const apiProviders = ['openai', 'openrouter', '9router', 'custom'] as const;
export type APIProvider = typeof apiProviders[number];
export const cliProviders = ['codex'] as const;
export type CLIProvider = typeof cliProviders[number];
export type TestStatus = 'succeeded' | 'failed' | null;

export type APIConnection = {
  id: string;
  kind: 'api';
  name: string;
  provider: APIProvider;
  baseURL: string;
  model: string;
  apiKey: string;
  responseFormat?: 'json_object';
  lastTestStatus: TestStatus;
};

export type CLIConnection = {
  id: string;
  kind: 'cli';
  name: string;
  provider: CLIProvider;
};

export type StoredAIConnection = APIConnection | CLIConnection;
export type AIConnectionState = { activeId: string | null; connections: StoredAIConnection[] };

export type AddAIConnectionInput =
  | { kind: 'api'; provider: APIProvider; name: string; baseURL?: string; model: string; apiKey: string }
  | { kind: 'cli'; provider: CLIProvider; name: string };
export type UpdateAIConnectionInput =
  | { kind: 'api'; provider: APIProvider; name: string; baseURL?: string; model: string; apiKey?: string }
  | { kind: 'cli'; provider: CLIProvider; name: string };

export const invalidConnectionsMessage = 'Saved AI connections are invalid. Clear them in Settings and add them again.';
const missingStateMessage = 'AI connections have not been loaded in this browser.';

function storage(): Storage {
  if (typeof window === 'undefined' || !window.localStorage) throw new Error('Browser storage is unavailable.');
  return window.localStorage;
}

export function createConnectionId(): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `aic_${random.replaceAll('-', '')}`;
}

export function defaultConnectionName(provider: APIProvider | CLIProvider): string {
  if (provider === 'openai') return 'OpenAI';
  if (provider === 'openrouter') return 'OpenRouter';
  if (provider === '9router') return '9Router';
  if (provider === 'custom') return 'Custom';
  return 'Codex';
}

export function providerDisplayName(provider: APIProvider | CLIProvider): string {
  if (provider === 'openai') return 'OpenAI';
  if (provider === 'openrouter') return 'OpenRouter';
  if (provider === '9router') return '9Router';
  if (provider === 'custom') return 'Custom OpenAI-compatible';
  return 'Codex CLI';
}

function validName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new Error('Enter a connection name of at most 80 characters without control characters.');
  }
  return name;
}

function normalizeAPI(input: { provider: APIProvider; name: string; baseURL?: string; model: string; apiKey: string }): Omit<APIConnection, 'id' | 'lastTestStatus'> {
  if (!apiProviders.includes(input.provider)) throw new Error('Choose a supported API provider.');
  const name = validName(input.name);
  const baseURL = input.provider === 'openai' ? defaultBaseURLs.openai
    : input.provider === 'openrouter' ? defaultBaseURLs.openrouter
      : input.baseURL ?? '';
  const responseFormat = input.provider === '9router' ? 'json_object' as const : undefined;
  const validated = validateCustomAIConnection({
    baseURL, model: input.model, apiKey: input.apiKey,
    ...(responseFormat ? { responseFormat } : {}),
  });
  return {
    kind: 'api', name, provider: input.provider, baseURL: validated.baseURL, model: validated.model, apiKey: validated.apiKey,
    ...(validated.responseFormat ? { responseFormat: validated.responseFormat } : {}),
  };
}

function normalizeConnection(value: unknown): StoredAIConnection {
  if (!value || typeof value !== 'object') throw new Error(invalidConnectionsMessage);
  const entry = value as Record<string, unknown>;
  if (typeof entry.id !== 'string' || !entry.id || entry.id.length > 128 || /[\u0000-\u001f\u007f]/.test(entry.id)) throw new Error(invalidConnectionsMessage);
  if (entry.kind === 'api') {
    if (!apiProviders.includes(entry.provider as APIProvider) || typeof entry.baseURL !== 'string' || typeof entry.model !== 'string' ||
        typeof entry.apiKey !== 'string' || !['succeeded', 'failed', null].includes(entry.lastTestStatus as TestStatus)) {
      throw new Error(invalidConnectionsMessage);
    }
    const provider = entry.provider as APIProvider;
    if ((provider === 'openai' || provider === 'openrouter') && entry.baseURL !== defaultBaseURLs[provider]) throw new Error(invalidConnectionsMessage);
    if (provider === '9router' && entry.responseFormat !== 'json_object') throw new Error(invalidConnectionsMessage);
    if (provider !== '9router' && entry.responseFormat !== undefined) throw new Error(invalidConnectionsMessage);
    let normalized;
    try {
      normalized = normalizeAPI({
        provider, name: entry.name as string, baseURL: entry.baseURL, model: entry.model, apiKey: entry.apiKey,
      });
    } catch {
      throw new Error(invalidConnectionsMessage);
    }
    if (provider === 'openai' || provider === 'openrouter' || provider === 'custom') {
      // Reject a saved entry that silently canonicalized different data.
      if (normalized.baseURL !== entry.baseURL || normalized.model !== entry.model || normalized.apiKey !== entry.apiKey) throw new Error(invalidConnectionsMessage);
    }
    return { id: entry.id, ...normalized, lastTestStatus: entry.lastTestStatus as TestStatus };
  }
  if (entry.kind === 'cli') {
    if (!cliProviders.includes(entry.provider as CLIProvider)) throw new Error(invalidConnectionsMessage);
    return { id: entry.id, kind: 'cli', provider: entry.provider as CLIProvider, name: validName(entry.name) };
  }
  throw new Error(invalidConnectionsMessage);
}

function parseState(raw: string): AIConnectionState {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error(invalidConnectionsMessage); }
  if (!value || typeof value !== 'object') throw new Error(invalidConnectionsMessage);
  const record = value as Record<string, unknown>;
  const activeId = record.activeId;
  if (!(activeId === null || (typeof activeId === 'string' && activeId.length <= 128))) throw new Error(invalidConnectionsMessage);
  if (!Array.isArray(record.connections) || record.connections.length > 100) throw new Error(invalidConnectionsMessage);
  let connections: StoredAIConnection[];
  try { connections = record.connections.map(normalizeConnection); } catch { throw new Error(invalidConnectionsMessage); }
  if (new Set(connections.map(item => item.id)).size !== connections.length) throw new Error(invalidConnectionsMessage);
  if (activeId !== null && !connections.some(item => item.id === activeId)) throw new Error(invalidConnectionsMessage);
  return { activeId: activeId as string | null, connections };
}

function readStateOrNull(): AIConnectionState | null {
  const raw = storage().getItem(aiConnectionsStorageKey);
  return raw === null ? null : parseState(raw);
}

function notify(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(aiConnectionsChangedEvent));
  }
}

function writeState(state: AIConnectionState): void {
  storage().setItem(aiConnectionsStorageKey, JSON.stringify(state));
  notify();
}

function loadedState(): AIConnectionState {
  const state = readStateOrNull();
  if (!state) throw new Error(missingStateMessage);
  return state;
}

function parseLegacyCustom(raw: string): CustomAIConnection {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('baseURL' in value) || typeof value.baseURL !== 'string' ||
        !('model' in value) || typeof value.model !== 'string' || !('apiKey' in value) || typeof value.apiKey !== 'string' ||
        ('responseFormat' in value && value.responseFormat !== 'json_object')) throw new Error();
    return validateCustomAIConnection({
      baseURL: value.baseURL, model: value.model, apiKey: value.apiKey,
      ...('responseFormat' in value ? { responseFormat: value.responseFormat as 'json_object' } : {}),
    });
  } catch {
    throw new Error(invalidConnectionsMessage);
  }
}

async function migrateLegacy(): Promise<AIConnectionState> {
  const store = storage();
  const legacyOpenAIKey = store.getItem(legacyOpenAIKeyStorageKey)?.trim() ?? '';
  const rawCustom = store.getItem(legacyCustomStorageKey);
  const legacyCustom = rawCustom === null ? null : parseLegacyCustom(rawCustom);
  const legacyCLI = store.getItem(legacyCLIProviderStorageKey);

  const connections: StoredAIConnection[] = [];
  let customId: string | null = null;
  let openAIId: string | null = null;
  let cliId: string | null = null;

  if (legacyCustom) {
    const provider: APIProvider = legacyCustom.responseFormat === 'json_object' ? '9router'
      : legacyCustom.baseURL === defaultBaseURLs.openrouter ? 'openrouter' : 'custom';
    const entry: APIConnection = {
      id: createConnectionId(),
      ...normalizeAPI({ provider, name: defaultConnectionName(provider), baseURL: legacyCustom.baseURL, model: legacyCustom.model, apiKey: legacyCustom.apiKey }),
      lastTestStatus: null,
    };
    connections.push(entry);
    customId = entry.id;
  }

  if (legacyOpenAIKey) {
    let model = defaultOpenAIModel;
    try {
      const snapshots = await listAIConnections();
      const selected = snapshots.find(item => item.isDefault && item.model) ?? snapshots.find(item => item.model);
      if (selected?.model && /^[A-Za-z0-9~][A-Za-z0-9_.:/@+~-]{0,199}$/.test(selected.model)) model = selected.model;
    } catch {
      throw new Error('Could not load the saved OpenAI metadata from the server. Try again.');
    }
    const entry: APIConnection = {
      id: createConnectionId(),
      ...normalizeAPI({ provider: 'openai', name: defaultConnectionName('openai'), model, apiKey: legacyOpenAIKey }),
      lastTestStatus: null,
    };
    connections.push(entry);
    openAIId = entry.id;
  }

  if (legacyCLI === 'codex') {
    const entry: CLIConnection = { id: createConnectionId(), kind: 'cli', name: defaultConnectionName('codex'), provider: 'codex' };
    connections.push(entry);
    cliId = entry.id;
  }

  const state: AIConnectionState = { activeId: customId ?? openAIId ?? cliId ?? null, connections };
  store.setItem(aiConnectionsStorageKey, JSON.stringify(state));
  store.removeItem(legacyOpenAIKeyStorageKey);
  store.removeItem(legacyCustomStorageKey);
  store.removeItem(legacyCLIProviderStorageKey);
  notify();
  return state;
}

let pendingMigration: Promise<AIConnectionState> | null = null;

export async function ensureAIConnectionState(): Promise<AIConnectionState> {
  const existing = readStateOrNull();
  if (existing) return existing;
  pendingMigration ??= migrateLegacy().finally(() => { pendingMigration = null; });
  return pendingMigration;
}

export function getAIConnectionState(): AIConnectionState {
  return loadedState();
}

export function activeAIConnection(state: AIConnectionState): StoredAIConnection | null {
  return state.connections.find(item => item.id === state.activeId) ?? null;
}

export function addAIConnection(input: AddAIConnectionInput): AIConnectionState {
  const state = loadedState();
  let connection: StoredAIConnection;
  if (input.kind === 'api') {
    if (!apiProviders.includes(input.provider)) throw new Error('Choose a supported API provider.');
    connection = { id: createConnectionId(), ...normalizeAPI(input), lastTestStatus: null };
  } else {
    if (!cliProviders.includes(input.provider)) throw new Error('Choose a supported CLI provider.');
    connection = { id: createConnectionId(), kind: 'cli', provider: input.provider, name: validName(input.name) };
  }
  const next = { ...state, connections: [...state.connections, connection] };
  writeState(next);
  return next;
}

export function updateAIConnection(id: string, input: UpdateAIConnectionInput): AIConnectionState {
  const state = loadedState();
  const existing = state.connections.find(item => item.id === id);
  if (!existing) throw new Error('AI connection not found.');
  if (existing.kind !== input.kind || existing.provider !== input.provider) {
    throw new Error('Connection type and provider cannot be changed. Add a new connection instead.');
  }
  let updated: StoredAIConnection;
  if (existing.kind === 'api' && input.kind === 'api') {
    const apiKey = input.apiKey?.trim() ? input.apiKey : existing.apiKey;
    updated = {
      id: existing.id,
      ...normalizeAPI({ provider: input.provider, name: input.name, baseURL: input.baseURL, model: input.model, apiKey }),
      lastTestStatus: null,
    };
  } else {
    updated = { id: existing.id, kind: 'cli', provider: input.provider as CLIProvider, name: validName(input.name) };
  }
  const next = { ...state, connections: state.connections.map(item => item.id === id ? updated : item) };
  writeState(next);
  return next;
}

export function deleteAIConnection(id: string): AIConnectionState {
  const state = loadedState();
  if (!state.connections.some(item => item.id === id)) throw new Error('AI connection not found.');
  const next = {
    activeId: state.activeId === id ? null : state.activeId,
    connections: state.connections.filter(item => item.id !== id),
  };
  writeState(next);
  return next;
}

export function activateAIConnection(id: string): AIConnectionState {
  const state = loadedState();
  if (!state.connections.some(item => item.id === id)) throw new Error('AI connection not found.');
  const next = { ...state, activeId: id };
  writeState(next);
  return next;
}

export function setAIConnectionTestStatus(id: string, status: 'succeeded' | 'failed'): AIConnectionState {
  const state = loadedState();
  const existing = state.connections.find(item => item.id === id);
  if (!existing || existing.kind !== 'api') throw new Error('AI connection not found.');
  const next = {
    ...state,
    connections: state.connections.map(item => item.id === id && item.kind === 'api' ? { ...item, lastTestStatus: status } : item),
  };
  writeState(next);
  return next;
}

export function clearAIConnectionStorage(): void {
  const store = storage();
  store.removeItem(aiConnectionsStorageKey);
  store.removeItem(legacyOpenAIKeyStorageKey);
  store.removeItem(legacyCustomStorageKey);
  store.removeItem(legacyCLIProviderStorageKey);
  notify();
}

export function subscribeAIConnections(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => undefined;
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea === window.localStorage && (event.key === aiConnectionsStorageKey || event.key === null)) listener();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(aiConnectionsChangedEvent, listener);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(aiConnectionsChangedEvent, listener);
  };
}

export function connectionKey(connection: StoredAIConnection | null): string {
  if (!connection) return '';
  if (connection.kind === 'api') {
    return JSON.stringify({
      id: connection.id, kind: connection.kind, provider: connection.provider, name: connection.name,
      baseURL: connection.baseURL, model: connection.model, apiKey: connection.apiKey, responseFormat: connection.responseFormat ?? null,
    });
  }
  return JSON.stringify({ id: connection.id, kind: connection.kind, provider: connection.provider, name: connection.name });
}

export function getActiveAIConnection(): StoredAIConnection | null {
  return activeAIConnection(getAIConnectionState());
}

export function toCustomAIConnection(connection: APIConnection): CustomAIConnection {
  return {
    baseURL: connection.baseURL, model: connection.model, apiKey: connection.apiKey,
    ...(connection.responseFormat ? { responseFormat: connection.responseFormat } : {}),
  };
}

export function apiConnectionRequest(connection: APIConnection): { key: string; model: string; baseURL?: string; responseFormat?: 'json_object' } {
  return {
    key: connection.apiKey, model: connection.model,
    ...(connection.provider === 'openai' ? {} : { baseURL: connection.baseURL }),
    ...(connection.responseFormat ? { responseFormat: connection.responseFormat } : {}),
  };
}
