import { beforeEach, describe, expect, it, vi } from 'vitest';

const importOutput = vi.fn();

vi.mock('../../../../../lib/cv-enrichment/local-import', () => ({
  LocalImportError: class LocalImportError extends Error {},
  importLocalOutput: (owner: unknown, input: unknown) => importOutput(owner, input),
}));

import { POST } from './route';

const body = {
  jobId: 'cve_12345678',
  nonce: 'a'.repeat(43),
  source: { revision: 'rev_12345678', textHash: `sha256:${'a'.repeat(64)}` },
  output: {
    schemaVersion: 1,
    summary: 'Review the supplied draft before using it.',
    suggestions: [{
      text: 'Use a clearer summary.',
      sourceText: 'Existing summary.',
      needsReview: true,
    }],
  },
  provenance: { provider: 'codex', model: null, cliVersion: '1.0.0' },
};

function request(value: unknown, ownerId = 'owner_12345678'): Request {
  return new Request('http://localhost/api/v1/cv-enrichment-jobs/local-import', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-lokr-owner-id': ownerId },
    body: JSON.stringify(value),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/v1/cv-enrichment-jobs/local-import', () => {
  it('imports a bounded review-only artifact for the authenticated owner', async () => {
    importOutput.mockResolvedValue({
      id: 'cva_12345678', jobId: body.jobId, reviewStatus: 'needs_review', importedAt: '2026-01-01T00:00:00.000Z',
    });

    const response = await POST(request(body));

    expect(response.status).toBe(201);
    expect(importOutput).toHaveBeenCalledWith({ ownerId: 'owner_12345678' }, body);
  });

  it('rejects expanded, unbounded, or non-review output before importing', async () => {
    const response = await POST(request({
      ...body,
      output: { ...body.output, suggestions: [{ ...body.output.suggestions[0], needsReview: false }], path: '/private' },
    }));

    expect(response.status).toBe(400);
    expect(importOutput).not.toHaveBeenCalled();
  });

  it('requires an owner context', async () => {
    const response = await POST(request(body, 'invalid'));

    expect(response.status).toBe(404);
    expect(importOutput).not.toHaveBeenCalled();
  });
});
