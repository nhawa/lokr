import { afterEach, describe, expect, it, vi } from 'vitest';

import { createResume, listResumes } from './client';

const values = new Map<string, string>();
const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };

afterEach(() => { values.clear(); vi.unstubAllGlobals(); });

describe('resume browser client', () => {
  it('uses a stable owner header when listing resumes', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ data: [], page: { nextCursor: null, limit: 25 } })));
    vi.stubGlobal('fetch', fetchMock);

    await listResumes();
    await listResumes();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = fetchMock.mock.calls[0][1] as RequestInit;
    const second = fetchMock.mock.calls[1][1] as RequestInit;
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/resumes');
    expect(new Headers(first.headers).get('x-lokr-owner-id')).toMatch(/^owner_[a-f0-9]{32}$/);
    expect(new Headers(second.headers).get('x-lokr-owner-id')).toBe(new Headers(first.headers).get('x-lokr-owner-id'));
  });

  it('creates a resume with the contract payload', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: 'resume_12345678', label: 'Backend CV', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', latestVersion: null }));
    vi.stubGlobal('fetch', fetchMock);

    await createResume('Backend CV');

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    expect(init.body).toBe(JSON.stringify({ label: 'Backend CV' }));
  });
});
