import { randomUUID } from 'node:crypto';

import type { CvEnrichmentFailureCategory } from '@lokr/core/ai/cv-enrichment-job';
import type { ClaimedCvEnrichmentJob, CvEnrichmentJobRepository } from '@lokr/database/worker';

export type CvEnrichmentProcessor = (job: ClaimedCvEnrichmentJob) => Promise<
  Readonly<{ status: 'completed' }> | Readonly<{ status: 'failed'; failureCategory: CvEnrichmentFailureCategory }>
>;

export type CvEnrichmentJobStore = Pick<CvEnrichmentJobRepository, 'claimNext' | 'complete' | 'fail'>;

export async function runCvEnrichmentOnce(
  workerId: string,
  processJob: CvEnrichmentProcessor,
  repository: CvEnrichmentJobStore,
): Promise<boolean> {
  const job = await repository.claimNext(workerId, randomUUID());
  if (!job) return false;

  const result = await processJob(job);
  if (result.status === 'completed') {
    await repository.complete(job.id, job.leaseToken, job.resumeRevision, job.resumeTextHash);
    return true;
  }

  await repository.fail(job.id, job.leaseToken, job.resumeRevision, job.resumeTextHash, result.failureCategory);
  return true;
}
