import { beforeEach, describe, expect, it, vi } from 'vitest';

const issueManifest = vi.fn();

vi.mock('../../../../../lib/cv-enrichment/manifest', () => ({
  LocalImportManifestError: class LocalImportManifestError extends Error {},
  issueLocalImportManifest: (owner: unknown, input: unknown) => issueManifest(owner, input),
}));

import { POST } from './route';

const body = {
  resumeId: 'resume_12345678',
  resumeVersionId: 'version_12345678',
  revision: 'rev_12345678',
};

function request(value: unknown, ownerId = 'owner_12345678'): Request {
  return new Request('http://localhost/api/v1/cv-enrichment-jobs/local-import-manifest', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-lokr-owner-id': ownerId },
    body: JSON.stringify(value),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/v1/cv-enrichment-jobs/local-import-manifest', () => {
  it('issues an owner-scoped manifest without accepting client secrets or paths', async () => {
    issueManifest.mockResolvedValue({
      jobId: 'cve_12345678',
      nonce: 'a'.repeat(43),
      expiresAt: '2026-01-01T00:15:00.000Z',
      source: { ...body, textHash: `sha256:${'a'.repeat(64)}` },
    });

    const response = await POST(request(body));

    expect(response.status).toBe(201);
    expect(issueManifest).toHaveBeenCalledWith({ ownerId: 'owner_12345678' }, body);
  });

  it('rejects malformed or expanded requests before issuance', async () => {
    const response = await POST(request({ ...body, path: '/private/resume.pdf' }));

    expect(response.status).toBe(400);
    expect(issueManifest).not.toHaveBeenCalled();
  });

  it('requires a valid owner context', async () => {
    const response = await POST(request(body, 'invalid'));

    expect(response.status).toBe(404);
    expect(issueManifest).not.toHaveBeenCalled();
  });
});
