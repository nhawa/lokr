import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { LocalDocumentProcessor } from './local-document-processor.js';
import { runOnce } from './index.js';

const storageRoot = path.join(process.cwd(), '.tmp-worker-test');

function checksum(bytes: Uint8Array): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

afterEach(async () => {
  delete process.env.RESUME_STORAGE_PATH;
  await rm(storageRoot, { recursive: true, force: true });
});

describe('upload extraction worker integration', () => {
  it('claims an upload-created job and persists locally parsed text as ready', async () => {
    const storageKey = randomBytes(32).toString('hex');
    const bytes = new TextEncoder().encode('plain text parser fixture');
    await mkdir(storageRoot, { recursive: true });
    await writeFile(path.join(storageRoot, storageKey), bytes);
    process.env.RESUME_STORAGE_PATH = storageRoot;

    const processor = new LocalDocumentProcessor(
      {
        open: async function open(versionId) {
          expect(versionId).toBe('version-1');
          const persistedBytes = await readFile(path.join(storageRoot, storageKey));
          expect(checksum(persistedBytes)).toBe(checksum(bytes));
          return { mimeType: 'application/pdf' as const, bytes: new Uint8Array(persistedBytes) };
        },
      },
      {
        parse: async function parse(input) {
          expect(input.bytes).toEqual(bytes);
          return { ok: true as const, result: { text: 'Safe PDF text', truncated: false, byteLength: 13 } };
        },
      },
    );
    const repository = {
      claimNext: vi.fn().mockResolvedValue({ id: 'job-1', versionId: 'version-1', leaseToken: 'lease-1' }),
      complete: vi.fn().mockResolvedValue(true),
      fail: vi.fn(),
    };
    await expect(runOnce('worker-1', function processJob(job) {
      return processor.process(job.versionId);
    }, repository as never)).resolves.toBe(true);

    expect(repository.complete).toHaveBeenCalledWith('job-1', 'version-1', 'lease-1', 'Safe PDF text');
    expect(repository.fail).not.toHaveBeenCalled();
  });
});
