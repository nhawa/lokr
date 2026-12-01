import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { LocalResumeFileStorage, ResumeStorageUnavailableError } from './storage';

const roots: string[] = [];

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'lokr-resumes-'));
  roots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe('LocalResumeFileStorage', () => {
  it('stores bytes under a random opaque key with private permissions', async () => {
    const root = await temporaryRoot();
    const publicRoot = path.join(root, 'public');
    const storage = await LocalResumeFileStorage.create(path.join(root, 'files'), publicRoot);
    const bytes = new TextEncoder().encode('%PDF-1.7 test CV');

    const { storageKey } = await storage.put({ ownerId: 'owner_secret', resumeId: 'resume_secret', versionId: 'version_secret', bytes, mimeType: 'application/pdf' });

    expect(storageKey).toMatch(/^[a-f0-9]{64}$/);
    expect(storageKey).not.toContain('secret');
    const filePath = path.join(root, 'files', storageKey);
    expect(await readFile(filePath)).toEqual(Buffer.from(bytes));
    expect((await stat(filePath)).mode & 0o077).toBe(0);
    expect((await stat(path.join(root, 'files'))).mode & 0o077).toBe(0);
  });

  it('rejects storage roots that overlap the public directory', async () => {
    const root = await temporaryRoot();
    const publicRoot = path.join(root, 'public');

    await expect(LocalResumeFileStorage.create(publicRoot, publicRoot)).rejects.toBeInstanceOf(ResumeStorageUnavailableError);
    await expect(LocalResumeFileStorage.create(path.join(publicRoot, 'files'), publicRoot)).rejects.toBeInstanceOf(ResumeStorageUnavailableError);
    await expect(LocalResumeFileStorage.create(root, publicRoot)).rejects.toBeInstanceOf(ResumeStorageUnavailableError);
  });

  it('rejects symlinked storage roots and invalid removal keys', async () => {
    const root = await temporaryRoot();
    const target = path.join(root, 'target');
    const linkedRoot = path.join(root, 'linked');
    await mkdir(target);
    await symlink(target, linkedRoot);

    await expect(LocalResumeFileStorage.create(linkedRoot, path.join(root, 'public'))).rejects.toBeInstanceOf(ResumeStorageUnavailableError);
    const storage = await LocalResumeFileStorage.create(path.join(root, 'files'), path.join(root, 'public'));
    await expect(storage.remove('../outside')).rejects.toBeInstanceOf(ResumeStorageUnavailableError);
  });

  it('reads only a valid stored file', async () => {
    const root = await temporaryRoot();
    const storage = await LocalResumeFileStorage.create(path.join(root, 'files'), path.join(root, 'public'));
    const { storageKey } = await storage.put({ ownerId: 'owner', resumeId: 'resume', versionId: 'version', bytes: new Uint8Array([1]), mimeType: 'application/pdf' });

    await expect(storage.read(storageKey)).resolves.toEqual(new Uint8Array([1]));
    await expect(storage.read('../outside')).rejects.toBeInstanceOf(ResumeStorageUnavailableError);
  });

  it('removes only a valid stored file', async () => {
    const root = await temporaryRoot();
    const storage = await LocalResumeFileStorage.create(path.join(root, 'files'), path.join(root, 'public'));
    const { storageKey } = await storage.put({ ownerId: 'owner', resumeId: 'resume', versionId: 'version', bytes: new Uint8Array([1]), mimeType: 'application/pdf' });

    await storage.remove(storageKey);

    expect(await readdir(path.join(root, 'files'))).toEqual([]);
  });
});
