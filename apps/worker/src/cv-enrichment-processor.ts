import { randomUUID } from 'node:crypto';

import type { CvEnrichmentFailureCategory } from '@lokr/core/ai/cv-enrichment-job';
import type { ClaimedCvEnrichmentJob } from '@lokr/database/worker';

export type CvEnrichmentRunnerRequest = Readonly<{
  protocolVersion: 1;
  requestId: string;
  task: Readonly<{
    taskId: string;
    type: 'resume_match';
    schemaVersion: 1;
    input: Record<string, unknown>;
    options: Readonly<{
      timeoutMs: number;
      maxOutputBytes: number;
    }>;
  }>;
  connection: Readonly<{
    id: string;
    kind: 'cli';
    provider: string;
    model?: string;
  }>;
}>;

export type CvEnrichmentRunnerResponse = Readonly<{
  result: Readonly<{
    status: 'completed' | 'failed' | 'cancelled';
    error?: Readonly<{
      code: RunnerErrorCode;
    }>;
  }>;
}>;

export type RunnerErrorCode = 'AUTH' | 'NOT_INSTALLED' | 'TIMEOUT' | 'LIMIT' | 'BAD_OUTPUT' | 'UNSUPPORTED' | 'INTERNAL';

export interface CvEnrichmentRunnerClient {
  execute(request: CvEnrichmentRunnerRequest): Promise<CvEnrichmentRunnerResponse>;
}

export type CvEnrichmentProcessResult =
  | Readonly<{ status: 'completed' }>
  | Readonly<{ status: 'failed'; failureCategory: CvEnrichmentFailureCategory }>;

export class CvEnrichmentProcessor {
  constructor(private readonly runner: CvEnrichmentRunnerClient) {}

  async process(job: ClaimedCvEnrichmentJob): Promise<CvEnrichmentProcessResult> {
    try {
      const response = await this.runner.execute(createRunnerRequest(job));
      if (response.result.status === 'completed') return { status: 'completed' };
      if (response.result.status === 'cancelled') return { status: 'failed', failureCategory: 'internal' };

      return { status: 'failed', failureCategory: toFailureCategory(response.result.error?.code) };
    } catch {
      return { status: 'failed', failureCategory: 'internal' };
    }
  }
}

export function createRunnerRequest(job: ClaimedCvEnrichmentJob): CvEnrichmentRunnerRequest {
  return {
    protocolVersion: 1,
    requestId: `request_${randomUUID().replaceAll('-', '')}`,
    task: {
      taskId: job.id,
      type: 'resume_match',
      schemaVersion: 1,
      input: {
        resumeId: job.resumeId,
        resumeVersionId: job.resumeVersionId,
        resumeRevision: job.resumeRevision,
        resumeTextHash: job.resumeTextHash,
      },
      options: {
        timeoutMs: 90_000,
        maxOutputBytes: 262_144,
      },
    },
    connection: {
      id: 'connection_unconfigured',
      kind: 'cli',
      provider: 'unconfigured',
    },
  };
}

function toFailureCategory(code: RunnerErrorCode | undefined): CvEnrichmentFailureCategory {
  switch (code) {
    case 'NOT_INSTALLED':
      return 'not_installed';
    case 'TIMEOUT':
      return 'timeout';
    case 'LIMIT':
      return 'limit';
    case 'BAD_OUTPUT':
      return 'bad_output';
    case 'UNSUPPORTED':
      return 'unsupported';
    default:
      return 'internal';
  }
}
