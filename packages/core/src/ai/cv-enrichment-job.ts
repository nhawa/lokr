export const CV_ENRICHMENT_JOB_SCHEMA_VERSION = 1;

export type CvEnrichmentExecutionMode = 'runner' | 'local_import';

export type CvEnrichmentJobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'imported';

export type CvEnrichmentFailureCategory =
  | 'bad_output'
  | 'internal'
  | 'limit'
  | 'not_installed'
  | 'timeout'
  | 'unsupported';

export type CreateCvEnrichmentJobInput = Readonly<{
  id: string;
  ownerId: string;
  resumeId: string;
  resumeVersionId: string;
  resumeRevision: string;
  resumeTextHash: string;
  consentProvider: 'openai';
  consentDataLeavesMachine: boolean;
  executionMode?: CvEnrichmentExecutionMode;
  localImportNonceHash?: string | null;
  localImportExpiresAt?: Date | null;
}>;

export type CvEnrichmentJobSnapshot = Readonly<{
  id: string;
  ownerId: string;
  resumeId: string;
  resumeVersionId: string;
  resumeRevision: string;
  resumeTextHash: string;
  consentProvider: 'openai';
  consentDataLeavesMachine: boolean;
  executionMode: CvEnrichmentExecutionMode;
  localImportNonceHash: string | null;
  localImportExpiresAt: Date | null;
  schemaVersion: typeof CV_ENRICHMENT_JOB_SCHEMA_VERSION;
  status: CvEnrichmentJobStatus;
  lockedAt: Date | null;
  lockedBy: string | null;
  leaseToken: string | null;
  leaseExpiresAt: Date | null;
  completedAt: Date | null;
  failedAt: Date | null;
  failureCategory: CvEnrichmentFailureCategory | null;
  createdAt: Date;
  cancelledAt: Date | null;
}>;

export function createPendingCvEnrichmentJob(
  input: CreateCvEnrichmentJobInput,
  createdAt: Date,
): CvEnrichmentJobSnapshot {
  return {
    ...input,
    executionMode: input.executionMode ?? 'runner',
    localImportNonceHash: input.localImportNonceHash ?? null,
    localImportExpiresAt: input.localImportExpiresAt ?? null,
    schemaVersion: CV_ENRICHMENT_JOB_SCHEMA_VERSION,
    status: 'pending',
    lockedAt: null,
    lockedBy: null,
    leaseToken: null,
    leaseExpiresAt: null,
    completedAt: null,
    failedAt: null,
    failureCategory: null,
    createdAt,
    cancelledAt: null,
  };
}

export function cancelCvEnrichmentJob(
  job: CvEnrichmentJobSnapshot,
  cancelledAt: Date,
): CvEnrichmentJobSnapshot {
  if (job.status === 'cancelled') return job;
  if (job.status !== 'pending') return job;

  return {
    ...job,
    status: 'cancelled',
    cancelledAt,
  };
}
