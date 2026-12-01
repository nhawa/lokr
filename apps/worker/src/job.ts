import { randomUUID } from 'node:crypto';
import { MAX_AUTOMATIC_ATTEMPTS, nextRetryAt, type ExtractionFailureCategory } from '@lokr/core/resumes/extraction-job';

export type ClaimedExtractionJob = Readonly<{ id: string; versionId: string; leaseToken: string; attempts: number }>;

export type ResumeExtractDocument = Readonly<{
  filename: string;
  mimeType: 'application/pdf' | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  text: string;
}>;

export interface ResumeExtractDocumentSource {
  open(versionId: string): Promise<ResumeExtractDocument | null>;
}

export function claimLease(now = new Date()): Readonly<{ token: string; expiresAt: Date }> {
  return { token: randomUUID(), expiresAt: new Date(now.getTime() + 60_000) };
}

export function retrySchedule(category: ExtractionFailureCategory, attempts: number, now = new Date()): Date | null {
  if (category !== 'transient_parser_failure' && category !== 'processing_unavailable') return null;
  if (attempts >= MAX_AUTOMATIC_ATTEMPTS) return null;
  return nextRetryAt(now, attempts);
}
