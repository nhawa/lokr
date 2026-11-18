import 'server-only';

import { createHash, randomUUID } from 'node:crypto';

import { opaqueIdSchema } from '../api-contract/common';
import type { OwnerContext, ResumeRepository } from './repository';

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

export async function getResumeBackend(): Promise<ResumeRepository> {
  if (!backend) {
    const { PostgresResumeRepository } = await import('./postgres-repository');
    backend = new PostgresResumeRepository();
  }
  return backend;
}
