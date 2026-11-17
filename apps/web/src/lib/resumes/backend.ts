import { createHash, randomUUID } from 'node:crypto';

import {
  MAX_RESUME_CONTENT_CHARACTERS,
  MAX_UPLOAD_BYTES,
  opaqueIdSchema,
  type PaginationQuery,
} from '../api-contract/common';
import {
  type ContentSource,
  type ExtractionFailureCategory,
  type ExtractionStatus,
  type ReviewStatus,
  type ResumeListResponse,
  type ResumeSummary,
  type ResumeVersionDetail,
  type UploadVersionMetadata,
} from './types';

export class ResumeError extends Error {
  constructor(public readonly code: 'not_found' | 'conflict' | 'unsupported_media_type' | 'invalid_file_signature' | 'upload_too_large' | 'extraction_unavailable', message?: string) {
    super(message);
  }
}

export type OwnerContext = Readonly<{ ownerId: string }>;

type Version = {
  id: string; resumeId: string; version: number; filename: string; mimeType: UploadVersionMetadata['mimeType']; byteSize: number;
  checksum: string; uploadedAt: string; extractionStatus: ExtractionStatus; reviewStatus: ReviewStatus;
  failure: ExtractionFailureCategory | null; parsedText: string | null; editedText: string | null;
  source: ContentSource; revision: string; reviewedAt: string | null; createdAt: string; updatedAt: string;
};
type Resume = { id: string; ownerId: string; label: string; createdAt: string; updatedAt: string; versions: Version[] };
type StoredFile = { ownerId: string; bytes: Uint8Array; mimeType: string; checksum: string };

function now(): string { return new Date().toISOString(); }
function id(prefix: string): string { return `${prefix}_${randomUUID().replaceAll('-', '')}`; }
function revision(): string { return `rev_${randomUUID().replaceAll('-', '')}`; }
function checksum(bytes: Uint8Array): string { return `sha256:${createHash('sha256').update(bytes).digest('hex')}`; }

/**
 * Infrastructure boundary. Replace this process-local adapter with the PostgreSQL repository
 * and private object-store adapter described in docs/implementation/RESUME_BACKEND_PLAN.md.
 * No route accesses these maps directly.
 */
class ResumeRepository {
  private readonly resumes = new Map<string, Resume>();
  private readonly files = new Map<string, StoredFile>();

  create(owner: OwnerContext, label: string): ResumeSummary {
    const time = now();
    const resume: Resume = { id: id('resume'), ownerId: owner.ownerId, label, createdAt: time, updatedAt: time, versions: [] };
    this.resumes.set(resume.id, resume);
    return this.summary(resume);
  }

  list(owner: OwnerContext, query: PaginationQuery): ResumeListResponse {
    const all = [...this.resumes.values()].filter((resume) => resume.ownerId === owner.ownerId)
      .sort((a, b) => query.direction === 'asc' ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt));
    const offset = query.cursor ? Number(Buffer.from(query.cursor, 'base64url').toString()) : 0;
    const safeOffset = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
    const selected = all.slice(safeOffset, safeOffset + query.limit);
    const next = safeOffset + selected.length < all.length ? Buffer.from(String(safeOffset + selected.length)).toString('base64url') : null;
    return { data: selected.map((resume) => this.summary(resume)), page: { nextCursor: next, limit: query.limit } };
  }

  upload(owner: OwnerContext, resumeId: string, metadata: UploadVersionMetadata, bytes: Uint8Array): ResumeVersionDetail {
    const resume = this.ownedResume(owner, resumeId);
    this.validateFile(metadata, bytes);
    const time = now();
    const version: Version = {
      id: id('version'), resumeId, version: resume.versions.length + 1, filename: metadata.filename, mimeType: metadata.mimeType,
      byteSize: bytes.byteLength, checksum: checksum(bytes), uploadedAt: time, extractionStatus: 'queued', reviewStatus: 'not_ready',
      failure: null, parsedText: null, editedText: null, source: 'parsed', revision: revision(), reviewedAt: null, createdAt: time, updatedAt: time,
    };
    // Storage is written only after all input validation; failed metadata writes remove it synchronously.
    const storageKey = `${owner.ownerId}/${resume.id}/${version.id}`;
    this.files.set(storageKey, { ownerId: owner.ownerId, bytes, mimeType: metadata.mimeType, checksum: version.checksum });
    resume.versions.push(version); resume.updatedAt = time;
    return this.detail(version);
  }

  detailFor(owner: OwnerContext, resumeId: string, versionId: string): ResumeVersionDetail {
    return this.detail(this.ownedVersion(owner, resumeId, versionId));
  }

  updateContent(owner: OwnerContext, resumeId: string, versionId: string, text: string, source: ContentSource, expectedRevision: string): ResumeVersionDetail {
    const version = this.ownedVersion(owner, resumeId, versionId);
    if (version.extractionStatus !== 'ready') throw new ResumeError('conflict');
    if (version.revision !== expectedRevision) throw new ResumeError('conflict');
    if (text.length > MAX_RESUME_CONTENT_CHARACTERS) throw new ResumeError('conflict');
    version.source = source;
    if (source === 'parsed') version.parsedText = text; else version.editedText = text;
    version.reviewStatus = 'needs_review'; version.reviewedAt = null; version.revision = revision(); version.updatedAt = now();
    return this.detail(version);
  }

  review(owner: OwnerContext, resumeId: string, versionId: string, expectedRevision: string): ResumeVersionDetail {
    const version = this.ownedVersion(owner, resumeId, versionId);
    if (version.extractionStatus !== 'ready' || version.revision !== expectedRevision) throw new ResumeError('conflict');
    version.reviewStatus = 'reviewed'; version.reviewedAt = now(); version.updatedAt = version.reviewedAt;
    return this.detail(version);
  }

  exportContent(owner: OwnerContext, resumeId: string, versionId: string, expectedRevision: string): { filename: string; text: string } {
    const version = this.ownedVersion(owner, resumeId, versionId);
    if (version.extractionStatus !== 'ready' || version.reviewStatus !== 'reviewed' || version.revision !== expectedRevision) throw new ResumeError('conflict');
    const text = version.source === 'owner_edit' ? version.editedText : version.parsedText;
    if (!text) throw new ResumeError('conflict');
    return { filename: version.filename, text };
  }

  /** Worker entrypoint: a job is claimed by moving queued -> processing before parsing. */
  completeExtraction(owner: OwnerContext, resumeId: string, versionId: string, text: string): ResumeVersionDetail {
    const version = this.ownedVersion(owner, resumeId, versionId);
    if (version.extractionStatus !== 'queued') throw new ResumeError('conflict');
    version.extractionStatus = 'processing';
    version.parsedText = text.trim();
    if (!version.parsedText) { version.extractionStatus = 'failed'; version.failure = 'unreadable_document'; return this.detail(version); }
    version.extractionStatus = 'ready'; version.reviewStatus = 'needs_review'; version.failure = null; version.updatedAt = now();
    return this.detail(version);
  }

  private ownedResume(owner: OwnerContext, resumeId: string): Resume {
    const resume = this.resumes.get(resumeId);
    if (!resume || resume.ownerId !== owner.ownerId) throw new ResumeError('not_found');
    return resume;
  }
  private ownedVersion(owner: OwnerContext, resumeId: string, versionId: string): Version {
    return this.ownedResume(owner, resumeId).versions.find((version) => version.id === versionId) ?? (() => { throw new ResumeError('not_found'); })();
  }
  private validateFile(metadata: UploadVersionMetadata, bytes: Uint8Array): void {
    if (bytes.byteLength > MAX_UPLOAD_BYTES || bytes.byteLength !== metadata.byteSize) throw new ResumeError('upload_too_large');
    const pdf = bytes.length >= 5 && new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-';
    const docx = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
    if ((metadata.mimeType === 'application/pdf' && !pdf) || (metadata.mimeType.includes('wordprocessingml') && !docx)) throw new ResumeError('invalid_file_signature');
  }
  private summary(resume: Resume): ResumeSummary {
    const latest = resume.versions.at(-1);
    return { id: resume.id, label: resume.label, createdAt: resume.createdAt, updatedAt: resume.updatedAt, latestVersion: latest ? { id: latest.id, version: latest.version, extractionStatus: latest.extractionStatus, reviewStatus: latest.reviewStatus, createdAt: latest.createdAt } : null };
  }
  private detail(version: Version): ResumeVersionDetail {
    const content = version.extractionStatus === 'ready' ? { parsedText: version.parsedText, editedText: version.editedText, source: version.source, revision: version.revision, reviewedAt: version.reviewedAt } : null;
    return { id: version.id, resumeId: version.resumeId, version: version.version, document: { filename: version.filename, mimeType: version.mimeType, byteSize: version.byteSize, checksum: version.checksum, uploadedAt: version.uploadedAt }, extractionStatus: version.extractionStatus, reviewStatus: version.reviewStatus, extractionFailureCategory: version.failure, content, createdAt: version.createdAt, updatedAt: version.updatedAt };
  }
}

const key = Symbol.for('lokr.resume.repository');
const globalStore = globalThis as typeof globalThis & { [key]?: ResumeRepository };
export const resumeBackend = globalStore[key] ?? (globalStore[key] = new ResumeRepository());

export function ownerFromRequest(request: Request): OwnerContext {
  const ownerId = request.headers.get('x-lokr-owner-id');
  if (!ownerId || !opaqueIdSchema.safeParse(ownerId).success) throw new ResumeError('not_found');
  return { ownerId };
}
