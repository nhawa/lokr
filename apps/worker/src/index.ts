import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { MAX_AUTOMATIC_ATTEMPTS } from '@lokr/core/resumes/extraction-job';
import { CvEnrichmentJobRepository, ResumeExtractionJobRepository, createDatabaseConnection, getDatabase } from '@lokr/database/worker';

import { CvEnrichmentProcessor, type CvEnrichmentRunnerClient } from './cv-enrichment-processor.js';
import { runCvEnrichmentOnce } from './cv-enrichment-worker.js';
import type { ResumeExtractionProcessResult } from './local-document-processor.js';
import { createLocalDocumentProcessor } from './local-processor.js';

export const WORKER_CONCURRENCY = 4;
export const LEASE_MS = 60_000;
export const HEARTBEAT_MS = 30_000;
export const POLL_MS = 1_000;

export type ResumeExtractionProcessor = (job: Readonly<{ id: string; versionId: string }>) => Promise<ResumeExtractionProcessResult>;

export type ResumeExtractionJobStore = Pick<ResumeExtractionJobRepository, 'claimNext' | 'complete' | 'fail' | 'renewLease'>;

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

// Heartbeats stop before finalizing, and a lost lease can never publish a result.
export async function runOnce(
  workerId: string,
  processJob: ResumeExtractionProcessor,
  repository: ResumeExtractionJobStore,
  heartbeatMs = HEARTBEAT_MS,
): Promise<boolean> {
  const job = await repository.claimNext(workerId, randomUUID());
  if (!job) return false;

  const heartbeatAbort = new AbortController();
  let leaseLost = false;
  const heartbeat = (async () => {
    while (!heartbeatAbort.signal.aborted) {
      try {
        await delay(heartbeatMs, undefined, { signal: heartbeatAbort.signal });
      } catch {
        break;
      }
      try {
        if (!await repository.renewLease(job.id, job.leaseToken)) {
          leaseLost = true;
          break;
        }
      } catch {
        leaseLost = true;
        break;
      }
    }
  })();

  let result: ResumeExtractionProcessResult;
  try {
    result = await processJob(job);
  } catch {
    result = { status: 'failed', failure: 'transient_parser_failure' };
  }
  heartbeatAbort.abort();
  await heartbeat;
  if (leaseLost) return true;

  if (result.status === 'completed') {
    await repository.complete(job.id, job.versionId, job.leaseToken, result.text);
    return true;
  }

  await repository.fail(job.id, job.versionId, job.leaseToken,
    result.status === 'unavailable' ? 'processing_unavailable' : result.failure);
  return true;
}

export async function runCvEnrichmentWorkerOnce(
  workerId: string,
  runner: CvEnrichmentRunnerClient,
): Promise<boolean> {
  const repository = new CvEnrichmentJobRepository(getDatabase());
  const processor = new CvEnrichmentProcessor(runner);

  return runCvEnrichmentOnce(workerId, function processJob(job) {
    return processor.process(job);
  }, repository);
}

export async function main(
  repository: ResumeExtractionJobStore,
  processor: ResumeExtractionProcessor,
  signal: AbortSignal,
): Promise<void> {
  const workerId = process.env.WORKER_ID ?? `resume-worker-${process.pid}`;
  async function poll(): Promise<void> {
    while (!signal.aborted) {
      let worked = false;
      try {
        worked = await runOnce(workerId, processor, repository);
      } catch {
        // Database errors can include query parameters, so never log the error.
        console.error('Resume extraction worker could not process a job.');
      }
      if (!worked && !signal.aborted) {
        try {
          await delay(POLL_MS, undefined, { signal });
        } catch {
          break;
        }
      }
    }
  }
  await Promise.all(Array.from({ length: WORKER_CONCURRENCY }, () => poll()));
}

export async function start(): Promise<void> {
  const connection = createDatabaseConnection();
  const processor = createLocalDocumentProcessor(connection.db);
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await main(new ResumeExtractionJobRepository(connection.db), function processJob(job): Promise<ResumeExtractionProcessResult> {
      return processor.process(job.versionId);
    }, shutdown.signal);
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    await connection.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void start().catch(() => {
    console.error('Resume extraction worker failed to start.');
    process.exitCode = 1;
  });
}
