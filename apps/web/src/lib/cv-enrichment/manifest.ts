import 'server-only';

import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { CvEnrichmentJobRepository, getDatabase, resumeVersions, resumes } from '@lokr/database';
import { and, eq } from 'drizzle-orm';

import { ResumeError } from '../resumes/backend';
import type { OwnerContext } from '../resumes/repository';
import type { CreateLocalImportManifest } from './contract';

export const LOCAL_IMPORT_MANIFEST_TTL_MS = 15 * 60 * 1000;

export class LocalImportManifestError extends Error {
  constructor(public readonly code: 'not_found' | 'conflict') {
    super(code);
  }
}

export type LocalImportManifest = Readonly<{
  jobId: string;
  nonce: string;
  expiresAt: string;
  source: Readonly<{
    resumeId: string;
    resumeVersionId: string;
    revision: string;
    textHash: string;
  }>;
}>;

export async function issueLocalImportManifest(
  owner: OwnerContext,
  input: CreateLocalImportManifest,
): Promise<LocalImportManifest> {
  const source = await findOwnedSource(owner, input.resumeId, input.resumeVersionId);
  if (!source) throw new ResumeError('not_found');
  if (source.revision !== input.revision || source.extractionStatus !== 'ready' || source.reviewStatus !== 'reviewed') {
    throw new LocalImportManifestError('conflict');
  }

  const text = source.source === 'owner_edit' ? source.editedText : source.parsedText;
  if (!text) throw new LocalImportManifestError('conflict');

  const nonce = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + LOCAL_IMPORT_MANIFEST_TTL_MS);
  const textHash = hashText(text);
  const job = await getRepository().createPending({
    id: `cve_${randomUUID().replaceAll('-', '')}`,
    ownerId: owner.ownerId,
    resumeId: input.resumeId,
    resumeVersionId: input.resumeVersionId,
    resumeRevision: source.revision,
    resumeTextHash: textHash,
    consentProvider: 'openai',
    consentDataLeavesMachine: true,
    executionMode: 'local_import',
    localImportNonceHash: hashNonce(nonce),
    localImportExpiresAt: expiresAt,
  });

  return {
    jobId: job.id,
    nonce,
    expiresAt: expiresAt.toISOString(),
    source: {
      resumeId: job.resumeId,
      resumeVersionId: job.resumeVersionId,
      revision: job.resumeRevision,
      textHash: job.resumeTextHash,
    },
  };
}

function getRepository(): CvEnrichmentJobRepository {
  return new CvEnrichmentJobRepository(getDatabase());
}

function hashNonce(nonce: string): string {
  return `sha256:${createHash('sha256').update(nonce, 'utf8').digest('hex')}`;
}

function hashText(text: string): string {
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
}

async function findOwnedSource(
  owner: OwnerContext,
  resumeId: string,
  resumeVersionId: string,
): Promise<{
  revision: string;
  extractionStatus: string;
  reviewStatus: string;
  source: string;
  parsedText: string | null;
  editedText: string | null;
} | undefined> {
  const [source] = await getDatabase()
    .select({
      revision: resumeVersions.revision,
      extractionStatus: resumeVersions.extractionStatus,
      reviewStatus: resumeVersions.reviewStatus,
      source: resumeVersions.source,
      parsedText: resumeVersions.parsedText,
      editedText: resumeVersions.editedText,
    })
    .from(resumeVersions)
    .innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
    .where(and(
      eq(resumes.ownerId, owner.ownerId),
      eq(resumes.id, resumeId),
      eq(resumeVersions.id, resumeVersionId),
      eq(resumeVersions.resumeId, resumeId),
    ))
    .limit(1);
  return source;
}
