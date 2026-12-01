export type ExtractionStatus = 'queued' | 'processing' | 'ready' | 'failed' | 'cancelled';
export type ExtractionFailureCategory = 'unsupported_document' | 'unreadable_document' | 'processing_unavailable' | 'transient_parser_failure';

export const MAX_AUTOMATIC_ATTEMPTS = 3;
export const MAX_MANUAL_RETRIES = 2;

export function isTerminal(status: ExtractionStatus): boolean {
  return status === 'ready' || status === 'failed' || status === 'cancelled';
}

export function isRetryableFailure(category: ExtractionFailureCategory): boolean {
  return category === 'processing_unavailable' || category === 'transient_parser_failure';
}

export function nextRetryAt(now: Date, attempts: number): Date | null {
  if (attempts >= MAX_AUTOMATIC_ATTEMPTS) return null;
  return new Date(now.getTime() + 1_000 * 2 ** attempts);
}

export function canManuallyRetry(status: ExtractionStatus, manualRetries: number): boolean {
  return (status === 'failed' || status === 'cancelled') && manualRetries < MAX_MANUAL_RETRIES;
}
