import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';

import { opaqueIdSchema } from '../api-contract/common';
import type { OwnerContext, ResumeRepository } from './repository';

const extractionWorkerModule = '@lokr/resume-worker';
import { LocalResumeFileStorage, unavailableResumeFileStorage } from './storage';

export class ResumeError extends Error {
  constructor(public readonly code: 'not_found' | 'conflict' | 'unsupported_media_type' | 'invalid_file_signature' | 'upload_too_large' | 'extraction_unavailable', message?: string) {
    super(message);
  }
}

export type { OwnerContext } from './repository';
export type { ResumeRepository } from './repository';

export function createOpaqueId(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll('-', '')}`;
}

export function createRevision(): string {
  return createOpaqueId('rev');
}

export function checksum(bytes: Uint8Array): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

export function ownerFromRequest(request: Request): OwnerContext {
  const ownerId = request.headers.get('x-lokr-owner-id');
  if (!ownerId || !opaqueIdSchema.safeParse(ownerId).success) throw new ResumeError('not_found');
  return { ownerId };
}

let backend: ResumeRepository | undefined;

export async function triggerResumeExtraction(): Promise<void> {
  if (process.env.LOKR_RESUME_EXTRACTION_TRIGGER !== 'in_process') return;

  try {
    const worker = await import(extractionWorkerModule);
    void worker.start().catch(() => undefined);
  } catch {
    // The dedicated worker service remains responsible for processing when unavailable here.
  }
}

export async function getResumeBackend(): Promise<ResumeRepository> {
  if (!backend) {
    const { PostgresResumeRepository } = await import('./postgres-repository');
    const applicationRoot = path.resolve(process.cwd());
    const storageRoot = process.env.RESUME_STORAGE_PATH
      ? path.resolve(process.env.RESUME_STORAGE_PATH)
      : path.resolve(applicationRoot, '.data', 'resumes');
    const publicRoot = path.resolve(applicationRoot, 'public');
    const storage = await LocalResumeFileStorage.create(storageRoot, publicRoot).catch(() => unavailableResumeFileStorage);
    backend = new PostgresResumeRepository(storage);
  }
  return backend;
}
