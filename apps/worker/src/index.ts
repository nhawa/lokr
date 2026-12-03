import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { MAX_AUTOMATIC_ATTEMPTS } from '@lokr/core/resumes/extraction-job';
import { CvEnrichmentJobRepository, ResumeExtractionJobRepository, createDatabaseConnection, getDatabase, uuidV7 } from '@lokr/database/worker';

import { CvEnrichmentProcessor, type CvEnrichmentRunnerClient } from './cv-enrichment-processor.js';
import { runCvEnrichmentOnce } from './cv-enrichment-worker.js';
import type { ResumeExtractionProcessResult } from './local-document-processor.js';
import { createLocalDocumentProcessor } from './local-processor.js';
import { ParserReservation } from './parser-bridge.js';

export const WORKER_CONCURRENCY = 4;
export const LEASE_MS = 60_000;
export const HEARTBEAT_MS = 30_000;
export const POLL_MS = 1_000;

export type ResumeExtractionProcessor = (job: Readonly<{ id: string; versionId: string }>, signal: AbortSignal, requestId: string, reservation?: ParserReservation) => Promise<ResumeExtractionProcessResult>;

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
  signal?: AbortSignal,
  reservation?: ParserReservation,
): Promise<boolean> {
  const requestId = uuidV7();
  if (signal?.aborted) return false;
  const job = await repository.claimNext(workerId, randomUUID(), requestId);
  if (!job) return false;

  const processingAbort = new AbortController();
  const cancel = () => processingAbort.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();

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
          processingAbort.abort();
          break;
        }
      } catch {
        leaseLost = true;
        processingAbort.abort();
        break;
      }
    }
  })();

  let result: ResumeExtractionProcessResult;
  try {
    result = await processJob(job, processingAbort.signal, requestId, reservation);
  } catch {
    result = { status: 'failed', failure: 'transient_parser_failure' };
  }
  heartbeatAbort.abort();
  await heartbeat;
  signal?.removeEventListener('abort', cancel);
  if (leaseLost || signal?.aborted) return true;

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
  acquire?: (signal: AbortSignal) => Promise<ParserReservation | null>,
): Promise<void> {
  const workerId = process.env.WORKER_ID ?? `resume-worker-${process.pid}`;
  async function poll(): Promise<void> {
    while (!signal.aborted) {
      let worked = false;
      try {
        const reservation = acquire ? await acquire(signal) : undefined;
        if (!acquire || reservation) {
          try {
            worked = await runOnce(workerId, processor, repository, HEARTBEAT_MS, signal, reservation ?? undefined);
          } finally {
            reservation?.close();
          }
        }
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
  const database = connection.db;
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await main(new ResumeExtractionJobRepository(database), async function processJob(job, signal, requestId, reservation): Promise<ResumeExtractionProcessResult> {
      if (!reservation) throw new Error('Parser reservation required');
      const cancel = () => reservation.cancel();
      signal.addEventListener('abort', cancel, { once: true });
      try {
        if (signal.aborted) cancel();
        const processor = createLocalDocumentProcessor(database, { parse: (input) => reservation.parse(input, requestId) });
        return await processor.process(job.versionId);
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    }, shutdown.signal, (signal) => ParserReservation.acquire(signal));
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
