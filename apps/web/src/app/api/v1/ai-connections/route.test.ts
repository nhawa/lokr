import { beforeEach, describe, expect, it, vi } from 'vitest';

const listSnapshots = vi.fn();
const saveSnapshot = vi.fn();

vi.mock('../../../../lib/ai-connections/backend', () => ({
  getAIConnectionRepository: () => ({ listSnapshots }),
  saveAIConnection: async (ownerId: string, input: unknown) => saveSnapshot(ownerId, input),
  toAIConnectionResponse: (connection: unknown) => connection,
}));


vi.mock('../../../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => {
    const ownerId = request.headers.get('cookie')?.match(/(?:^|; )test_session=([^;]+)/)?.[1];
    return ownerId && ownerId !== 'invalid' ? { ownerId } : null;
  },
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));

import { GET, PUT } from './route';

const connection = {
  id: 'aic_12345678',
  kind: 'api',
  provider: 'openai',
  model: 'gpt-4.1-mini',
  isDefault: true,
  lastTestedAt: null,
  lastTestStatus: null,
};

function request(method: string, body?: unknown, ownerId = 'owner_12345678'): Request {
  return new Request('http://localhost/api/v1/ai-connections', {
    method,
    headers: { 'content-type': 'application/json', cookie: `test_session=${ownerId}`, origin: 'http://localhost', 'x-lokr-owner-id': 'owner_spoofed' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('/api/v1/ai-connections', () => {
  it('lists only the requesting owner’s safe connection metadata', async () => {
    listSnapshots.mockResolvedValue([connection]);

    const response = await GET(request('GET'));

    expect(response.status).toBe(200);
    expect(listSnapshots).toHaveBeenCalledWith('owner_12345678');
    expect(await response.json()).toEqual({ data: [connection] });
  });

  it('saves validated metadata for the requesting owner', async () => {
    saveSnapshot.mockResolvedValue(connection);

    const response = await PUT(request('PUT', {
      id: 'aic_12345678',
      provider: 'openai',
      model: 'gpt-4.1-mini',
      isDefault: true,
    }));

    expect(response.status).toBe(200);
    expect(saveSnapshot).toHaveBeenCalledWith('owner_12345678', {
      id: 'aic_12345678',
      provider: 'openai',
      model: 'gpt-4.1-mini',
      isDefault: true,
    });
    const responseBody = await response.json();
    expect(responseBody).not.toHaveProperty('secretRef');
    expect(responseBody).not.toHaveProperty('hasSecret');
  });

  it('rejects secret-bearing request bodies', async () => {
    const response = await PUT(request('PUT', {
      provider: 'openai',
      model: 'gpt-4.1-mini',
      apiKey: 'sk-secret',
    }));

    expect(response.status).toBe(400);
    expect(saveSnapshot).not.toHaveBeenCalled();
  });

  it('does not access data without a valid owner context', async () => {
    const response = await GET(request('GET', undefined, 'invalid'));

    expect(response.status).toBe(401);
    expect(listSnapshots).not.toHaveBeenCalled();
  });
});
