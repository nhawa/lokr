import { randomUUID } from 'node:crypto';

import { MAX_AUTOMATIC_ATTEMPTS, type ExtractionFailureCategory } from '@lokr/core/resumes/extraction-job';
import type { ResumeExtractionJobRepository } from '@lokr/database';

import { CvEnrichmentProcessor, type CvEnrichmentRunnerClient } from './cv-enrichment-processor.js';
import { runCvEnrichmentOnce } from './cv-enrichment-worker.js';
import { LocalDocumentProcessor, type ResumeExtractionProcessResult } from './local-document-processor.js';

export const WORKER_CONCURRENCY = 4;
export const LEASE_MS = 60_000;
export const HEARTBEAT_MS = 30_000;

export type ResumeExtractionProcessor = (job: Readonly<{ id: string; versionId: string }>) => Promise<ResumeExtractionProcessResult>;

export type ResumeExtractionJobStore = Pick<ResumeExtractionJobRepository, 'claimNext' | 'complete'> & {
  fail(jobId: string, versionId: string, leaseToken: string, failureCategory: ExtractionFailureCategory): Promise<boolean>;
};

export function workerConfiguration(): Readonly<{
  concurrency: number;
  leaseMs: number;
  heartbeatMs: number;
  maxAutomaticAttempts: number;
}> {
  return {
    concurrency: WORKER_CONCURRENCY,
    leaseMs: LEASE_MS,
    heartbeatMs: HEARTBEAT_MS,
    maxAutomaticAttempts: MAX_AUTOMATIC_ATTEMPTS,
  };
}

/**
 * Claims and processes at most one job. Unavailable processing leaves the
 * lease to expire; validated successful and terminal failed work transitions
 * are persisted with the claimed lease token.
 */
export async function runOnce(
  workerId: string,
  processJob: ResumeExtractionProcessor,
  repository: ResumeExtractionJobStore,
): Promise<boolean> {
  const job = await repository.claimNext(workerId, randomUUID());
  if (!job) return false;

  let result: ResumeExtractionProcessResult;
  try {
    result = await processJob(job);
  } catch {
    result = { status: 'failed', failure: 'transient_parser_failure' };
  }

  if (result.status === 'completed') {
    await repository.complete(job.id, job.versionId, job.leaseToken, result.text);
    return true;
  }

  if (result.status === 'failed') {
    await repository.fail(job.id, job.versionId, job.leaseToken, result.failure);
  }
  return true;
}

export async function runCvEnrichmentWorkerOnce(
  workerId: string,
  runner: CvEnrichmentRunnerClient,
): Promise<boolean> {
  const { CvEnrichmentJobRepository, getDatabase } = await import('@lokr/database');
  const repository = new CvEnrichmentJobRepository(getDatabase());
  const processor = new CvEnrichmentProcessor(runner);

  return runCvEnrichmentOnce(workerId, function processJob(job) {
    return processor.process(job);
  }, repository);
}

export async function main(repository: ResumeExtractionJobStore, processor: ResumeExtractionProcessor): Promise<void> {
  const workerId = process.env.WORKER_ID ?? `resume-worker-${process.pid}`;
  while (await runOnce(workerId, processor, repository)) {
    // Drain all work available when this worker starts, then exit.
  }
}

export async function start(): Promise<void> {
  const { ResumeExtractionJobRepository, getDatabase } = await import('@lokr/database');
  const { createLocalDocumentProcessor } = await import('./local-processor.js');
  const processor = createLocalDocumentProcessor();
  await main(new ResumeExtractionJobRepository(getDatabase()), function processJob(job): Promise<ResumeExtractionProcessResult> {
    return processor.process(job.versionId);
  });
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  void start();
}
