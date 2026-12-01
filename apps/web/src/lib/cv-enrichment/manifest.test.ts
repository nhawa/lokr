import { createHash } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const createPending = vi.fn();
const select = vi.fn();

vi.mock('@lokr/database', () => ({
  CvEnrichmentJobRepository: class CvEnrichmentJobRepository {
    createPending = createPending;
  },
  getDatabase: () => ({ select }),
  resumeVersions: {
    revision: 'revision', extractionStatus: 'extractionStatus', reviewStatus: 'reviewStatus', source: 'source', parsedText: 'parsedText', editedText: 'editedText', resumeId: 'resumeVersionResumeId', id: 'versionId',
  },
  resumes: { id: 'resumeId', ownerId: 'ownerId' },
}));

vi.mock('drizzle-orm', () => ({
  and: vi.fn(),
  eq: vi.fn(),
}));

import { LOCAL_IMPORT_MANIFEST_TTL_MS, issueLocalImportManifest, LocalImportManifestError } from './manifest';

const input = {
  resumeId: 'resume_12345678',
  resumeVersionId: 'version_12345678',
  revision: 'rev_12345678',
};

function source(row: unknown) {
  return {
    from: () => ({
      innerJoin: () => ({
        where: () => ({ limit: async () => [row] }),
      }),
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  createPending.mockImplementation(async (value) => ({ ...value }));
});

describe('issueLocalImportManifest', () => {
  it('creates a bounded one-time local-import manifest without source text or paths', async () => {
    select.mockReturnValue(source({
      revision: input.revision,
      extractionStatus: 'ready',
      reviewStatus: 'reviewed',
      source: 'parsed',
      parsedText: 'Verified resume content',
      editedText: null,
    }));
    const now = new Date('2026-01-01T00:00:00.000Z');
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const manifest = await issueLocalImportManifest({ ownerId: 'owner_12345678' }, input);

    expect(manifest).toMatchObject({
      jobId: expect.stringMatching(/^cve_[a-f0-9]{32}$/),
      nonce: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      expiresAt: new Date(now.getTime() + LOCAL_IMPORT_MANIFEST_TTL_MS).toISOString(),
      source: {
        ...input,
        textHash: `sha256:${createHash('sha256').update('Verified resume content').digest('hex')}`,
      },
    });
    expect(JSON.stringify(manifest)).not.toContain('Verified resume content');
    expect(createPending).toHaveBeenCalledWith(expect.objectContaining({
      ownerId: 'owner_12345678',
      executionMode: 'local_import',
      localImportExpiresAt: new Date(now.getTime() + LOCAL_IMPORT_MANIFEST_TTL_MS),
      localImportNonceHash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
      resumeRevision: input.revision,
    }));
    expect(createPending.mock.calls[0][0].localImportNonceHash).not.toBe(manifest.nonce);
    vi.useRealTimers();
  });

  it('fails closed when the owned source is not reviewed and ready', async () => {
    select.mockReturnValue(source({
      revision: input.revision,
      extractionStatus: 'ready',
      reviewStatus: 'needs_review',
      source: 'parsed',
      parsedText: 'Resume text',
      editedText: null,
    }));

    await expect(issueLocalImportManifest({ ownerId: 'owner_12345678' }, input)).rejects.toBeInstanceOf(LocalImportManifestError);
    expect(createPending).not.toHaveBeenCalled();
  });
});
