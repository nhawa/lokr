import type { ContentSource, ExtractionFailureCategory, ExtractionStatus, ReviewStatus, ResumeSummary, ResumeVersionDetail } from './types';

export function toIso(value: Date): string {
  return value.toISOString();
}

export function extractionStatus(value: string): ExtractionStatus {
  if (value === 'queued' || value === 'processing' || value === 'ready' || value === 'failed') return value;
  throw new Error('Invalid persisted extraction status.');
}

export function reviewStatus(value: string): ReviewStatus {
  if (value === 'not_ready' || value === 'needs_review' || value === 'reviewed') return value;
  throw new Error('Invalid persisted review status.');
}

export function contentSource(value: string): ContentSource {
  if (value === 'parsed' || value === 'owner_edit') return value;
  throw new Error('Invalid persisted content source.');
}

export function extractionFailureCategory(value: string | null): ExtractionFailureCategory | null {
  if (value === 'transient_parser_failure') return 'processing_unavailable';
  if (value === null || value === 'unsupported_document' || value === 'unreadable_document' || value === 'processing_unavailable') return value;
  throw new Error('Invalid persisted extraction failure category.');
}

export function mapResumeSummary(row: {
  id: string; label: string; createdAt: Date; updatedAt: Date;
  versionId: string | null; version: number | null; extractionStatus: string | null; reviewStatus: string | null; versionCreatedAt: Date | null;
}): ResumeSummary {
  const latestVersion = row.versionId === null || row.version === null || row.extractionStatus === null || row.reviewStatus === null || row.versionCreatedAt === null
    ? null
    : { id: row.versionId, version: row.version, extractionStatus: extractionStatus(row.extractionStatus), reviewStatus: reviewStatus(row.reviewStatus), createdAt: toIso(row.versionCreatedAt) };
  return { id: row.id, label: row.label, createdAt: toIso(row.createdAt), updatedAt: toIso(row.updatedAt), latestVersion };
}

export function mapResumeVersion(row: {
  id: string; resumeId: string; version: number; filename: string; mimeType: string; byteSize: bigint; checksum: string; uploadedAt: Date;
  extractionStatus: string; reviewStatus: string; extractionFailureCategory: string | null; parsedText: string | null; editedText: string | null;
  source: string; revision: string; reviewedAt: Date | null; createdAt: Date; updatedAt: Date;
}): ResumeVersionDetail {
  const status = extractionStatus(row.extractionStatus);
  const content = status === 'ready'
    ? { parsedText: row.parsedText, editedText: row.editedText, source: contentSource(row.source), revision: row.revision, reviewedAt: row.reviewedAt === null ? null : toIso(row.reviewedAt) }
    : null;
  return {
    id: row.id, resumeId: row.resumeId, version: row.version,
    document: { filename: row.filename, mimeType: row.mimeType as ResumeVersionDetail['document']['mimeType'], byteSize: Number(row.byteSize), checksum: row.checksum, uploadedAt: toIso(row.uploadedAt) },
    extractionStatus: status, reviewStatus: reviewStatus(row.reviewStatus), extractionFailureCategory: extractionFailureCategory(row.extractionFailureCategory), content,
    createdAt: toIso(row.createdAt), updatedAt: toIso(row.updatedAt),
  };
}
