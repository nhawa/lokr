import { and, asc, eq, isNull, lte, or, sql } from 'drizzle-orm';

import { resumeExtractionJobs, resumeVersions } from './schema';
import type { ExtractionFailureCategory } from '@lokr/core/resumes/extraction-job';

import type { DatabaseClient } from './client';

export const EXTRACTION_LEASE_SECONDS = 60;
const EXTRACTION_LEASE_INTERVAL = sql`interval '60 seconds'`;

export type ClaimedResumeExtractionJob = Readonly<{
  id: string;
  versionId: string;
  leaseToken: string;
  attempts: number;
  leaseExpiresAt: Date;
}>;

export class ResumeExtractionJobRepository {
  constructor(private readonly database: DatabaseClient) {}

  async claimNext(workerId: string, leaseToken: string): Promise<ClaimedResumeExtractionJob | null> {
    return this.database.transaction(async (transaction) => {
      const [job] = await transaction
        .select({ id: resumeExtractionJobs.id })
        .from(resumeExtractionJobs)
        .where(
          and(
            eq(resumeExtractionJobs.status, 'queued'),
            or(isNull(resumeExtractionJobs.nextAttemptAt), lte(resumeExtractionJobs.nextAttemptAt, sql`clock_timestamp()`)),
          ),
        )
        .orderBy(asc(resumeExtractionJobs.createdAt))
        .limit(1)
        .for('update', { skipLocked: true });

      if (!job) return null;

      const [claimed] = await transaction
        .update(resumeExtractionJobs)
        .set({
          status: 'processing',
          lockedAt: sql`clock_timestamp()`,
          lockedBy: workerId,
          leaseToken,
          leaseExpiresAt: sql`clock_timestamp() + ${EXTRACTION_LEASE_INTERVAL}`,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(and(eq(resumeExtractionJobs.id, job.id), eq(resumeExtractionJobs.status, 'queued')))
        .returning({
          id: resumeExtractionJobs.id,
          versionId: resumeExtractionJobs.versionId,
          leaseToken: resumeExtractionJobs.leaseToken,
          attempts: resumeExtractionJobs.attempts,
          leaseExpiresAt: resumeExtractionJobs.leaseExpiresAt,
        });

      if (!claimed) return null;
      if (!claimed.leaseToken || !claimed.leaseExpiresAt) throw new Error('Claimed extraction job has no lease.');

      const updatedVersions = await transaction
        .update(resumeVersions)
        .set({ extractionStatus: 'processing', updatedAt: sql`clock_timestamp()` })
        .where(and(eq(resumeVersions.id, claimed.versionId), eq(resumeVersions.extractionStatus, 'queued')))
        .returning({ id: resumeVersions.id });
      if (updatedVersions.length !== 1) throw new Error('Extraction version is not queued.');

      return {
        id: claimed.id,
        versionId: claimed.versionId,
        leaseToken: claimed.leaseToken,
        attempts: claimed.attempts,
        leaseExpiresAt: claimed.leaseExpiresAt,
      };
    });
  }

  async renewLease(jobId: string, leaseToken: string): Promise<Date | null> {
    const [renewed] = await this.database
      .update(resumeExtractionJobs)
      .set({
        leaseExpiresAt: sql`clock_timestamp() + ${EXTRACTION_LEASE_INTERVAL}`,
        updatedAt: sql`clock_timestamp()`,
      })
      .where(
        and(
          eq(resumeExtractionJobs.id, jobId),
          eq(resumeExtractionJobs.status, 'processing'),
          eq(resumeExtractionJobs.leaseToken, leaseToken),
          sql`${resumeExtractionJobs.leaseExpiresAt} > clock_timestamp()`,
        ),
      )
      .returning({ leaseExpiresAt: resumeExtractionJobs.leaseExpiresAt });

    return renewed?.leaseExpiresAt ?? null;
  }

  async fail(jobId: string, versionId: string, leaseToken: string, failureCategory: ExtractionFailureCategory): Promise<boolean> {
    return this.database.transaction(async (transaction) => {
      const [failed] = await transaction
        .update(resumeExtractionJobs)
        .set({
          status: 'failed',
          lockedAt: null,
          lockedBy: null,
          leaseToken: null,
          leaseExpiresAt: null,
          failureCategory,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(
          and(
            eq(resumeExtractionJobs.id, jobId),
            eq(resumeExtractionJobs.versionId, versionId),
            eq(resumeExtractionJobs.status, 'processing'),
            eq(resumeExtractionJobs.leaseToken, leaseToken),
            sql`${resumeExtractionJobs.leaseExpiresAt} > clock_timestamp()`,
          ),
        )
        .returning({ id: resumeExtractionJobs.id });

      if (!failed) return false;

      const updatedVersions = await transaction
        .update(resumeVersions)
        .set({
          extractionStatus: 'failed',
          extractionFailureCategory: failureCategory,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(and(eq(resumeVersions.id, versionId), eq(resumeVersions.extractionStatus, 'processing')))
        .returning({ id: resumeVersions.id });
      if (updatedVersions.length !== 1) throw new Error('Extraction version is not processing.');

      return true;
    });
  }

  async complete(jobId: string, versionId: string, leaseToken: string, parsedText: string): Promise<boolean> {
    return this.database.transaction(async (transaction) => {
      const [job] = await transaction
        .select({ id: resumeExtractionJobs.id })
        .from(resumeExtractionJobs)
        .where(eq(resumeExtractionJobs.id, jobId))
        .for('update');

      if (!job) return false;

      const [completed] = await transaction
        .update(resumeExtractionJobs)
        .set({
          status: 'ready',
          lockedAt: null,
          lockedBy: null,
          leaseToken: null,
          leaseExpiresAt: null,
          failureCategory: null,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(
          and(
            eq(resumeExtractionJobs.id, jobId),
            eq(resumeExtractionJobs.versionId, versionId),
            eq(resumeExtractionJobs.status, 'processing'),
            eq(resumeExtractionJobs.leaseToken, leaseToken),
            sql`${resumeExtractionJobs.leaseExpiresAt} > clock_timestamp()`,
          ),
        )
        .returning({ id: resumeExtractionJobs.id });

      if (!completed) return false;

      const updatedVersions = await transaction
        .update(resumeVersions)
        .set({
          extractionStatus: 'ready',
          parsedText,
          extractionFailureCategory: null,
          reviewStatus: 'needs_review',
          updatedAt: sql`clock_timestamp()`,
        })
        .where(and(eq(resumeVersions.id, versionId), eq(resumeVersions.extractionStatus, 'processing')))
        .returning({ id: resumeVersions.id });
      if (updatedVersions.length !== 1) throw new Error('Extraction version is not processing.');

      return true;
    });
  }
}
