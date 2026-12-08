import { and, asc, eq, isNull, lte, or, sql } from 'drizzle-orm';

import { resumeExtractionJobs, resumes, resumeVersions } from './schema';
import { isRetryableFailure, MAX_AUTOMATIC_ATTEMPTS, type ExtractionFailureCategory } from '@lokr/core/resumes/extraction-job';

import type { DatabaseClient } from './client';
import { uuidV7 } from './uuid-v7';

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

  async claimNext(workerId: string, leaseToken: string, parserRequestId = uuidV7()): Promise<ClaimedResumeExtractionJob | null> {
    return this.database.transaction(async (transaction) => {
      // Recover one abandoned lease per claim. Locking the job serializes recovery
      // with renewals and completions from the previous worker.
      const [expired] = await transaction
        .select({ id: resumeExtractionJobs.id, versionId: resumeExtractionJobs.versionId, attempts: resumeExtractionJobs.attempts })
        .from(resumeExtractionJobs)
        .where(and(
          eq(resumeExtractionJobs.status, 'processing'),
          or(isNull(resumeExtractionJobs.leaseExpiresAt), lte(resumeExtractionJobs.leaseExpiresAt, sql`clock_timestamp()`)),
        ))
        .orderBy(asc(resumeExtractionJobs.leaseExpiresAt))
        .limit(1)
        .for('update', { skipLocked: true });

      if (expired) {
        const retry = expired.attempts < MAX_AUTOMATIC_ATTEMPTS;
        await transaction.update(resumeExtractionJobs).set({
          status: retry ? 'queued' : 'failed',
          lockedAt: null,
          lockedBy: null,
          leaseToken: null,
          parserRequestId: null,
          leaseExpiresAt: null,
          nextAttemptAt: retry ? sql`clock_timestamp() + make_interval(secs => power(2, ${expired.attempts})::integer)` : null,
          failureCategory: retry ? null : 'processing_unavailable',
          updatedAt: sql`clock_timestamp()`,
        }).where(eq(resumeExtractionJobs.id, expired.id));
        const versions = await transaction.update(resumeVersions).set({
          extractionStatus: retry ? 'queued' : 'failed',
          extractionFailureCategory: retry ? null : 'processing_unavailable',
          updatedAt: sql`clock_timestamp()`,
        }).where(and(eq(resumeVersions.id, expired.versionId), eq(resumeVersions.extractionStatus, 'processing')))
          .returning({ id: resumeVersions.id });
        if (versions.length !== 1) throw new Error('Extraction version is not processing.');
      }

      const [job] = await transaction
        .select({ id: resumeExtractionJobs.id })
        .from(resumeExtractionJobs)
        .innerJoin(resumeVersions, eq(resumeVersions.id, resumeExtractionJobs.versionId))
        .innerJoin(resumes, eq(resumes.id, resumeVersions.resumeId))
        .where(
          and(
            eq(resumeExtractionJobs.status, 'queued'),
            isNull(resumes.archivedAt),
            or(isNull(resumeExtractionJobs.nextAttemptAt), lte(resumeExtractionJobs.nextAttemptAt, sql`clock_timestamp()`)),
          ),
        )
        .orderBy(asc(resumeExtractionJobs.createdAt))
        .limit(1)
        .for('update', { of: [resumes, resumeExtractionJobs], skipLocked: true });

      if (!job) return null;

      const [claimed] = await transaction
        .update(resumeExtractionJobs)
        .set({
          status: 'processing',
          attempts: sql`${resumeExtractionJobs.attempts} + 1`,
          nextAttemptAt: null,
          failureCategory: null,
          lockedAt: sql`clock_timestamp()`,
          lockedBy: workerId,
          leaseToken,
          parserRequestId,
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
      const [current] = await transaction.select({ attempts: resumeExtractionJobs.attempts })
        .from(resumeExtractionJobs)
        .where(and(
          eq(resumeExtractionJobs.id, jobId),
          eq(resumeExtractionJobs.versionId, versionId),
          eq(resumeExtractionJobs.status, 'processing'),
          eq(resumeExtractionJobs.leaseToken, leaseToken),
          sql`${resumeExtractionJobs.leaseExpiresAt} > clock_timestamp()`,
        )).for('update');
      if (!current) return false;
      const retry = isRetryableFailure(failureCategory) && current.attempts < MAX_AUTOMATIC_ATTEMPTS;

      const [failed] = await transaction
        .update(resumeExtractionJobs)
        .set({
          status: retry ? 'queued' : 'failed',
          lockedAt: null,
          lockedBy: null,
          leaseToken: null,
          parserRequestId: null,
          leaseExpiresAt: null,
          nextAttemptAt: retry ? sql`clock_timestamp() + make_interval(secs => power(2, ${current.attempts})::integer)` : null,
          failureCategory: retry ? null : failureCategory,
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
          extractionStatus: retry ? 'queued' : 'failed',
          extractionFailureCategory: retry ? null : failureCategory,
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
          parserRequestId: null,
          leaseExpiresAt: null,
          nextAttemptAt: null,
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
