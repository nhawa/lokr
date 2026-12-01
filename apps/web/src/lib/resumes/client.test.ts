import { afterEach, describe, expect, it, vi } from 'vitest';

import { createResume, listResumes, waitForExtraction } from './client';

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

  it('refreshes extraction status until it becomes ready', async () => {
    vi.stubGlobal('window', { localStorage: storage, setTimeout: (callback: () => void) => { callback(); return 0; } });
    const queued = { id: 'version_12345678', resumeId: 'resume_12345678', version: 1, document: { filename: 'resume.pdf', mimeType: 'application/pdf', byteSize: 5, checksum: `sha256:${'a'.repeat(64)}`, uploadedAt: '2026-01-01T00:00:00.000Z' }, extractionStatus: 'queued', reviewStatus: 'not_ready', extractionFailureCategory: null, content: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
    const ready = { ...queued, extractionStatus: 'ready', reviewStatus: 'needs_review', content: { parsedText: 'CV text', editedText: null, source: 'parsed', revision: 'rev_12345678', reviewedAt: null } };
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(queued)).mockResolvedValueOnce(Response.json(ready));
    vi.stubGlobal('fetch', fetchMock);

    await expect(waitForExtraction('resume_12345678', 'version_12345678', { intervalMs: 0 })).resolves.toEqual(ready);
    expect(fetchMock).toHaveBeenCalledTimes(2);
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
