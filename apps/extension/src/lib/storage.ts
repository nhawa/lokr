export type Connection = { accessToken: string; refreshToken: string; expiresAt: number; ownerId: string };
type StoredState = { instanceUrl?: string; connection?: Connection };

function getStoredState(): Promise<StoredState> {
  const { promise, resolve, reject } = Promise.withResolvers<StoredState>();
  chrome.storage.local.get(['instanceUrl', 'connection'], (result) => {
    if (chrome.runtime.lastError) reject(new Error('Storage unavailable.'));
    else resolve(result as StoredState);
  });
  return promise;
}

function setStoredState(values: StoredState): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  chrome.storage.local.set(values, () => {
    if (chrome.runtime.lastError) reject(new Error('Storage unavailable.'));
    else resolve();
  });
  return promise;
}

export async function getInstanceUrl(): Promise<string> {
  return (await getStoredState()).instanceUrl ?? '';
}

export async function setInstanceUrl(value: string): Promise<void> {
  await setStoredState({ instanceUrl: value.replace(/\/$/, '') });
}

export async function getConnection(): Promise<Connection | null> {
  return (await getStoredState()).connection ?? null;
}

export async function setConnection(connection: Connection): Promise<void> {
  await setStoredState({ connection });
}

export async function clearConnection(): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  chrome.storage.local.remove('connection', () => {
    if (chrome.runtime.lastError) reject(new Error('Storage unavailable.'));
    else resolve();
  });
  return promise;
}
