import { describe, expect, it } from 'vitest';

import { ResumeError } from './backend';
import { PostgresResumeRepository } from './postgres-repository';
import type { ResumeFileStorage } from './storage';

const storage: ResumeFileStorage = {
  async put({ ownerId, resumeId, versionId }): Promise<{ storageKey: string }> {
    return { storageKey: `opaque/${ownerId}/${resumeId}/${versionId}` };
  },
  async remove(): Promise<void> {},
  async read(): Promise<Uint8Array> { return new Uint8Array(); },
};

// Database-backed lifecycle queries are covered by the opt-in PostgreSQL integration suite.
// This verifies the storage boundary fails safely before persistence is attempted.
describe('resume storage boundary', () => {
  it('rejects invalid signatures before private storage is invoked', async () => {
    let stored = false;
    const repository = new PostgresResumeRepository({
      ...storage,
      async put(): Promise<{ storageKey: string }> {
        stored = true;
        return { storageKey: 'opaque/key' };
      },
    });

    await expect(
      repository.upload(
        { ownerId: 'owner_test0001' },
        'resume_test0001',
        { filename: 'resume.pdf', mimeType: 'application/pdf', byteSize: 20 },
        new TextEncoder().encode('<html>not pdf</html>'),
      ),
    ).rejects.toMatchObject({ code: 'invalid_file_signature' } satisfies Partial<ResumeError>);
    expect(stored).toBe(false);
  });
});
