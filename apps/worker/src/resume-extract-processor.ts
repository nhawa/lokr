import {
  RESUME_EXTRACT_SCHEMA_VERSION,
  resumeExtractTaskSchema,
  validateResumeExtractResult,
  type ResumeExtractAdapter,
  type ResumeExtractConnection,
} from '@lokr/core/ai/resume-extract';

import type { ResumeExtractionProcessResult } from './local-document-processor.js';
import type { ResumeExtractDocumentSource } from './job.js';

const API_FAILURE: ResumeExtractionProcessResult = {
  status: 'failed',
  failure: 'processing_unavailable',
};

const INVALID_OUTPUT_FAILURE: ResumeExtractionProcessResult = {
  status: 'failed',
  failure: 'unreadable_document',
};

export class ResumeExtractProcessor {
  constructor(
    private readonly source: ResumeExtractDocumentSource,
    private readonly adapter: ResumeExtractAdapter,
    private readonly connection: ResumeExtractConnection,
  ) {}

  async process(job: Readonly<{ id: string; versionId: string }>): Promise<ResumeExtractionProcessResult> {
    const document = await this.source.open(job.versionId);
    if (!document) return { status: 'unavailable' };

    const task = resumeExtractTaskSchema.parse({
      id: job.id,
      type: 'resume_extract',
      schemaVersion: RESUME_EXTRACT_SCHEMA_VERSION,
      input: {
        resumeVersionId: job.versionId,
        document,
      },
      options: {
        timeoutMs: 30_000,
        maxOutputBytes: 1_000_000,
      },
    });

    let result: unknown;
    try {
      result = await this.adapter.extract(task, this.connection);
    } catch {
      return API_FAILURE;
    }

    try {
      return { status: 'completed', text: validateResumeExtractResult(task, result).output.text };
    } catch {
      return INVALID_OUTPUT_FAILURE;
    }
  }
}
