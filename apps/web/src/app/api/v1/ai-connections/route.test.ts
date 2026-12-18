import { beforeEach, describe, expect, it, vi } from 'vitest';

const listSnapshots = vi.fn();

vi.mock('../../../../lib/ai-connections/backend', () => ({
  getAIConnectionRepository: () => ({ listSnapshots }),
  toAIConnectionResponse: (connection: unknown) => connection,
}));


vi.mock('../../../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => {
    const ownerId = request.headers.get('cookie')?.match(/(?:^|; )test_session=([^;]+)/)?.[1];
    return ownerId && ownerId !== 'invalid' ? { ownerId } : null;
  },
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));

import * as route from './route';

const connection = {
  id: 'aic_12345678',
  kind: 'api',
  provider: 'openai',
  model: 'gpt-4.1-mini',
  isDefault: true,
  lastTestedAt: null,
  lastTestStatus: null,
};

function request(method: string, ownerId = 'owner_12345678'): Request {
  return new Request('http://localhost/api/v1/ai-connections', {
    method,
    headers: { 'content-type': 'application/json', cookie: `test_session=${ownerId}`, origin: 'http://localhost', 'x-lokr-owner-id': 'owner_spoofed' },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('/api/v1/ai-connections', () => {
  it('lists only the requesting owner’s safe connection metadata', async () => {
    listSnapshots.mockResolvedValue([connection]);

    const response = await route.GET(request('GET'));

    expect(response.status).toBe(200);
    expect(listSnapshots).toHaveBeenCalledWith('owner_12345678');
    expect(await response.json()).toEqual({ data: [connection] });
  });

  it('does not access data without a valid owner context', async () => {
    const response = await route.GET(request('GET', 'invalid'));

    expect(response.status).toBe(401);
    expect(listSnapshots).not.toHaveBeenCalled();
  });

  it('no longer exposes a write handler', () => {
    expect('PUT' in route).toBe(false);
    expect('POST' in route).toBe(false);
  });
});
