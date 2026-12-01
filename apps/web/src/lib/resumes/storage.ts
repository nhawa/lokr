import 'server-only';

import { randomBytes } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface ResumeFileStorage {
  put(input: {
    ownerId: string;
    resumeId: string;
    versionId: string;
    bytes: Uint8Array;
    mimeType: string;
  }): Promise<{ storageKey: string }>;
  remove(storageKey: string): Promise<void>;
  read(storageKey: string): Promise<Uint8Array>;
}

export class ResumeStorageUnavailableError extends Error {
  constructor() {
    super('Private resume file storage is unavailable.');
  }
}

function isWithin(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function isOpaqueKey(value: string): boolean {
  return /^[a-f0-9]{64}$/.test(value);
}

export class LocalResumeFileStorage implements ResumeFileStorage {
  private constructor(private readonly root: string) {}

  static async create(root: string, publicRoot: string): Promise<LocalResumeFileStorage> {
    const resolvedRoot = path.resolve(root);
    const resolvedPublicRoot = path.resolve(publicRoot);
    if (isWithin(resolvedRoot, resolvedPublicRoot) || isWithin(resolvedPublicRoot, resolvedRoot)) {
      throw new ResumeStorageUnavailableError();
    }

    await mkdir(resolvedRoot, { recursive: true, mode: 0o700 });
    if ((await lstat(resolvedRoot)).isSymbolicLink()) throw new ResumeStorageUnavailableError();
    const canonicalRoot = await realpath(resolvedRoot);
    const canonicalPublicRoot = await realpath(resolvedPublicRoot).catch(() => resolvedPublicRoot);
    if (isWithin(canonicalRoot, canonicalPublicRoot) || isWithin(canonicalPublicRoot, canonicalRoot)) {
      throw new ResumeStorageUnavailableError();
    }

    const rootStats = await stat(canonicalRoot);
    if (!rootStats.isDirectory() || rootStats.isSymbolicLink()) throw new ResumeStorageUnavailableError();
    return new LocalResumeFileStorage(canonicalRoot);
  }

  async put(input: ResumeFileStorage['put'] extends (input: infer T) => Promise<unknown> ? T : never): Promise<{ storageKey: string }> {
    const storageKey = randomBytes(32).toString('hex');
    const destination = this.pathFor(storageKey);
    const temporary = this.pathFor(`.${storageKey}.${randomBytes(16).toString('hex')}.tmp`, true);

    try {
      await writeFile(temporary, input.bytes, { mode: 0o600, flag: 'wx' });
      await rename(temporary, destination);
      return { storageKey };
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined);
      throw new ResumeStorageUnavailableError();
    }
  }

  async remove(storageKey: string): Promise<void> {
    try {
      if (!isOpaqueKey(storageKey)) throw new Error('Invalid storage key');
      await rm(this.pathFor(storageKey), { force: true });
    } catch {
      throw new ResumeStorageUnavailableError();
    }
  }

  async read(storageKey: string): Promise<Uint8Array> {
    try {
      if (!isOpaqueKey(storageKey)) throw new Error('Invalid storage key');
      return new Uint8Array(await readFile(this.pathFor(storageKey)));
    } catch {
      throw new ResumeStorageUnavailableError();
    }
  }

  private pathFor(name: string, temporary = false): string {
    if (!temporary && !isOpaqueKey(name)) throw new ResumeStorageUnavailableError();
    const candidate = path.resolve(this.root, name);
    if (!isWithin(this.root, candidate)) throw new ResumeStorageUnavailableError();
    return candidate;
  }
}

/**
 * The default deliberately refuses uploads until a durable private storage adapter is configured.
 * It does not expose reads or storage keys to the HTTP layer.
 */
export const unavailableResumeFileStorage: ResumeFileStorage = {
  async put(): Promise<{ storageKey: string }> {
    throw new ResumeStorageUnavailableError();
  },
  async remove(): Promise<void> {},
  async read(): Promise<Uint8Array> {
    throw new ResumeStorageUnavailableError();
  },
};
