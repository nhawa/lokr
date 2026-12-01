import { afterEach, describe, expect, it, vi } from 'vitest';

import { cancelCvEnrichmentJob, createCvEnrichmentJob, createLocalImportManifest, importLocalOutput, listCvEnrichmentArtifacts, reviewCvEnrichmentArtifact } from './client';

const values = new Map<string, string>();
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
};

const input = {
  resumeId: 'resume_12345678',
  resumeVersionId: 'version_12345678',
  revision: 'rev_12345678',
  consent: { provider: 'openai' as const, dataLeavesMachine: true as const },
};

afterEach(() => {
  values.clear();
  vi.unstubAllGlobals();
});

describe('CV enrichment browser client', () => {
  it('creates an enrichment job with an explicit consent snapshot', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: 'cve_12345678', status: 'pending' }));
    vi.stubGlobal('fetch', fetchMock);

    await createCvEnrichmentJob(input);

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/cv-enrichment-jobs');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(JSON.stringify(input));
    expect(new Headers(init.headers).get('x-lokr-owner-id')).toMatch(/^owner_[a-f0-9]{32}$/);
  });

  it('cancels an enrichment job using the owner-scoped API', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: 'cve_12345678', status: 'cancelled' }));
    vi.stubGlobal('fetch', fetchMock);

    await cancelCvEnrichmentJob('cve_12345678');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/cv-enrichment-jobs/cve_12345678/cancel');
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe('POST');
  });

  it('lists imported suggestions and records a review action through the owner-scoped API', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json({ id: 'cva_12345678', reviewStatus: 'reviewed', reviewedAt: '2026-01-01T00:00:00.000Z' }));
    vi.stubGlobal('fetch', fetchMock);

    await listCvEnrichmentArtifacts(input.resumeId, input.resumeVersionId);
    await reviewCvEnrichmentArtifact(input.resumeId, input.resumeVersionId, 'cva_12345678', 'accept');

    expect(fetchMock.mock.calls[0][0]).toBe(`/api/v1/resumes/${input.resumeId}/versions/${input.resumeVersionId}/cv-enrichment-artifacts`);
    expect(fetchMock.mock.calls[1][0]).toBe(`/api/v1/resumes/${input.resumeId}/versions/${input.resumeVersionId}/cv-enrichment-artifacts/cva_12345678/review`);
    expect((fetchMock.mock.calls[1][1] as RequestInit).body).toBe(JSON.stringify({ action: 'accept' }));
  });

  it('issues a manifest and imports a local CLI result through the owner-scoped API', async () => {
    vi.stubGlobal('window', { localStorage: storage });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ jobId: 'cve_12345678', nonce: 'a'.repeat(43) }))
      .mockResolvedValueOnce(Response.json({ id: 'cva_12345678', reviewStatus: 'needs_review' }));
    vi.stubGlobal('fetch', fetchMock);

    await createLocalImportManifest({ resumeId: input.resumeId, resumeVersionId: input.resumeVersionId, revision: input.revision });
    await importLocalOutput({
      jobId: 'cve_12345678', nonce: 'a'.repeat(43),
      source: { revision: input.revision, textHash: `sha256:${'a'.repeat(64)}` },
      output: { schemaVersion: 1, summary: 'Review this result.', suggestions: [] },
      provenance: { provider: 'codex', model: null, cliVersion: null },
    });

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/cv-enrichment-jobs/local-import-manifest');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/cv-enrichment-jobs/local-import');
    expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe('POST');
  });
});
