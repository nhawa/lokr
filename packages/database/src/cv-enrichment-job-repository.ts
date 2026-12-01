import { and, asc, eq, isNull, sql } from 'drizzle-orm';

import { cvEnrichmentArtifacts, cvEnrichmentJobs } from './schema';
import type { DatabaseClient } from './client';
import type {
  CreateCvEnrichmentJobInput,
  CvEnrichmentFailureCategory,
  CvEnrichmentJobSnapshot,
} from '@lokr/core/ai/cv-enrichment-job';

export const CV_ENRICHMENT_LEASE_SECONDS = 60;
const CV_ENRICHMENT_LEASE_INTERVAL = sql`interval '60 seconds'`;

export type ClaimedCvEnrichmentJob = Readonly<{
  id: string;
  ownerId: string;
  resumeId: string;
  resumeVersionId: string;
  resumeRevision: string;
  resumeTextHash: string;
  leaseToken: string;
  leaseExpiresAt: Date;
}>;

export type CreateCvEnrichmentArtifactInput = Readonly<{
  id: string;
  jobId: string;
  ownerId: string;
  resumeId: string;
  resumeVersionId: string;
  resumeRevision: string;
  resumeTextHash: string;
  provider: string;
  model: string | null;
  cliVersion: string | null;
  output: string;
  provenance: string;
}>;

export type CvEnrichmentArtifactSnapshot = Readonly<CreateCvEnrichmentArtifactInput & {
  schemaVersion: 1;
  reviewStatus: 'needs_review' | 'reviewed';
  reviewedAt: Date | null;
  importedAt: Date;
}>;

export class CvEnrichmentJobRepository {
  constructor(private readonly database: DatabaseClient) {}

  async createPending(input: CreateCvEnrichmentJobInput): Promise<CvEnrichmentJobSnapshot> {
    const [job] = await this.database
      .insert(cvEnrichmentJobs)
      .values({
        ...input,
        consentDataLeavesMachine: input.consentDataLeavesMachine ? 1 : 0,
        schemaVersion: 1,
        status: 'pending',
      })
      .returning();

    return toSnapshot(job);
  }

  async claimNext(workerId: string, leaseToken: string): Promise<ClaimedCvEnrichmentJob | null> {
    return this.database.transaction(async (transaction) => {
      const [job] = await transaction
        .select({ id: cvEnrichmentJobs.id })
        .from(cvEnrichmentJobs)
        .where(and(eq(cvEnrichmentJobs.status, 'pending'), eq(cvEnrichmentJobs.executionMode, 'runner')))
        .orderBy(asc(cvEnrichmentJobs.createdAt))
        .limit(1)
        .for('update', { skipLocked: true });

      if (!job) return null;

      const [claimed] = await transaction
        .update(cvEnrichmentJobs)
        .set({
          status: 'running',
          lockedAt: sql`clock_timestamp()`,
          lockedBy: workerId,
          leaseToken,
          leaseExpiresAt: sql`clock_timestamp() + ${CV_ENRICHMENT_LEASE_INTERVAL}`,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(and(eq(cvEnrichmentJobs.id, job.id), eq(cvEnrichmentJobs.status, 'pending')))
        .returning({
          id: cvEnrichmentJobs.id,
          ownerId: cvEnrichmentJobs.ownerId,
          resumeId: cvEnrichmentJobs.resumeId,
          resumeVersionId: cvEnrichmentJobs.resumeVersionId,
          resumeRevision: cvEnrichmentJobs.resumeRevision,
          resumeTextHash: cvEnrichmentJobs.resumeTextHash,
          leaseToken: cvEnrichmentJobs.leaseToken,
          leaseExpiresAt: cvEnrichmentJobs.leaseExpiresAt,
        });

      if (!claimed?.leaseToken || !claimed.leaseExpiresAt) return null;
      return claimed as ClaimedCvEnrichmentJob;
    });
  }

  async renewLease(jobId: string, leaseToken: string): Promise<Date | null> {
    const [renewed] = await this.database
      .update(cvEnrichmentJobs)
      .set({
        leaseExpiresAt: sql`clock_timestamp() + ${CV_ENRICHMENT_LEASE_INTERVAL}`,
        updatedAt: sql`clock_timestamp()`,
      })
      .where(activeLease(jobId, leaseToken))
      .returning({ leaseExpiresAt: cvEnrichmentJobs.leaseExpiresAt });

    return renewed?.leaseExpiresAt ?? null;
  }

  async complete(
    jobId: string,
    leaseToken: string,
    resumeRevision: string,
    resumeTextHash: string,
  ): Promise<boolean> {
    return this.finish(jobId, leaseToken, resumeRevision, resumeTextHash, {
      status: 'completed',
      completedAt: sql`clock_timestamp()`,
      failedAt: null,
      failureCategory: null,
    });
  }

  async fail(
    jobId: string,
    leaseToken: string,
    resumeRevision: string,
    resumeTextHash: string,
    failureCategory: CvEnrichmentFailureCategory,
  ): Promise<boolean> {
    return this.finish(jobId, leaseToken, resumeRevision, resumeTextHash, {
      status: 'failed',
      completedAt: null,
      failedAt: sql`clock_timestamp()`,
      failureCategory,
    });
  }

  async createArtifact(input: CreateCvEnrichmentArtifactInput): Promise<CvEnrichmentArtifactSnapshot> {
    const [artifact] = await this.database
      .insert(cvEnrichmentArtifacts)
      .values({
        ...input,
        schemaVersion: 1,
        reviewStatus: 'needs_review',
      })
      .returning();

    return {
      id: artifact.id,
      jobId: artifact.jobId,
      ownerId: artifact.ownerId,
      resumeId: artifact.resumeId,
      resumeVersionId: artifact.resumeVersionId,
      resumeRevision: artifact.resumeRevision,
      resumeTextHash: artifact.resumeTextHash,
      provider: artifact.provider,
      model: artifact.model,
      cliVersion: artifact.cliVersion,
      output: artifact.output,
      provenance: artifact.provenance,
      schemaVersion: 1,
      reviewStatus: artifact.reviewStatus as 'needs_review' | 'reviewed',
      reviewedAt: artifact.reviewedAt,
      importedAt: artifact.importedAt,
    };
  }

  async cancel(ownerId: string, jobId: string): Promise<CvEnrichmentJobSnapshot | null> {
    const [job] = await this.database
      .update(cvEnrichmentJobs)
      .set({
        status: 'cancelled',
        cancelledAt: sql`clock_timestamp()`,
        updatedAt: sql`clock_timestamp()`,
      })
      .where(
        and(
          eq(cvEnrichmentJobs.id, jobId),
          eq(cvEnrichmentJobs.ownerId, ownerId),
          eq(cvEnrichmentJobs.status, 'pending'),
        ),
      )
      .returning();

    return job ? toSnapshot(job) : null;
  }

  private async finish(
    jobId: string,
    leaseToken: string,
    resumeRevision: string,
    resumeTextHash: string,
    completion: {
      status: 'completed' | 'failed';
      completedAt: ReturnType<typeof sql> | null;
      failedAt: ReturnType<typeof sql> | null;
      failureCategory: CvEnrichmentFailureCategory | null;
    },
  ): Promise<boolean> {
    const [job] = await this.database
      .update(cvEnrichmentJobs)
      .set({
        ...completion,
        lockedAt: null,
        lockedBy: null,
        leaseToken: null,
        leaseExpiresAt: null,
        updatedAt: sql`clock_timestamp()`,
      })
      .where(
        and(
          activeLease(jobId, leaseToken),
          eq(cvEnrichmentJobs.resumeRevision, resumeRevision),
          eq(cvEnrichmentJobs.resumeTextHash, resumeTextHash),
        ),
      )
      .returning({ id: cvEnrichmentJobs.id });

    return Boolean(job);
  }
}

function activeLease(jobId: string, leaseToken: string) {
  return and(
    eq(cvEnrichmentJobs.id, jobId),
    eq(cvEnrichmentJobs.status, 'running'),
    eq(cvEnrichmentJobs.leaseToken, leaseToken),
    sql`${cvEnrichmentJobs.leaseExpiresAt} > clock_timestamp()`,
  );
}

type CvEnrichmentJobRow = typeof cvEnrichmentJobs.$inferSelect;

function toSnapshot(job: CvEnrichmentJobRow): CvEnrichmentJobSnapshot {
  return {
    id: job.id,
    ownerId: job.ownerId,
    resumeId: job.resumeId,
    resumeVersionId: job.resumeVersionId,
    resumeRevision: job.resumeRevision,
    resumeTextHash: job.resumeTextHash,
    consentProvider: job.consentProvider as 'openai',
    consentDataLeavesMachine: job.consentDataLeavesMachine === 1,
    executionMode: job.executionMode as 'runner' | 'local_import',
    localImportNonceHash: job.localImportNonceHash,
    localImportExpiresAt: job.localImportExpiresAt,
    schemaVersion: 1,
    status: job.status as CvEnrichmentJobSnapshot['status'],
    lockedAt: job.lockedAt,
    lockedBy: job.lockedBy,
    leaseToken: job.leaseToken,
    leaseExpiresAt: job.leaseExpiresAt,
    completedAt: job.completedAt,
    failedAt: job.failedAt,
    failureCategory: job.failureCategory as CvEnrichmentFailureCategory | null,
    createdAt: job.createdAt,
    cancelledAt: job.cancelledAt,
  };
}
