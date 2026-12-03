import { beforeEach, describe, expect, it, vi } from 'vitest';

const repository = { dashboard: vi.fn() };
vi.mock('../../../../lib/applications/backend', () => ({ getApplicationRepository: () => repository }));
vi.mock('../../../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => request.headers.get('cookie') === 'session=valid' ? { ownerId: 'owner-1' } : null,
  isTrustedOrigin: () => true,
}));
import { GET } from './route';

beforeEach(() => vi.resetAllMocks());
describe('dashboard API', () => {
  it('returns owner-scoped activity and tasks', async () => {
    const data = { activity: [{ id: 'event-1', applicationId: 'application-1', type: 'created', oldStatus: null, newStatus: 'saved', note: null, createdAt: '2026-01-01T00:00:00.000Z', job: { title: 'Engineer', company: 'Example' } }], tasks: [{ applicationId: 'application-1', text: 'Follow up', dueAt: null, job: { title: 'Engineer', company: 'Example' } }] };
    repository.dashboard.mockResolvedValue(data);
    const response = await GET(new Request('http://localhost/api/v1/dashboard', { headers: { cookie: 'session=valid' } }));
    expect(await response.json()).toEqual(data);
    expect(repository.dashboard).toHaveBeenCalledWith('owner-1');
  });
  it('requires authentication and reports repository failures', async () => {
    expect((await GET(new Request('http://localhost/api/v1/dashboard'))).status).toBe(401);
    expect(repository.dashboard).not.toHaveBeenCalled();
    repository.dashboard.mockRejectedValue(new Error('private database detail'));
    const response = await GET(new Request('http://localhost/api/v1/dashboard', { headers: { cookie: 'session=valid' } }));
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('private database detail');
  });
});
