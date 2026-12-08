import 'server-only';

import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { getDatabase, resumeAuditEvents, resumeExtractionJobs, resumeFiles, resumes, resumeVersions } from '@lokr/database';
import { MAX_MANUAL_RETRIES } from '@lokr/core/resumes/extraction-job';

import { MAX_UPLOAD_BYTES, type PaginationQuery } from '../api-contract/common';
import { uploadVersionMetadataSchema } from '../api-contract/resumes';
import { ResumeError, checksum, createOpaqueId, createRevision } from './backend';
import { mapResumeSummary, mapResumeVersion } from './mapper';
import type { OwnerContext, ResumeRepository } from './repository';
import { ResumeStorageUnavailableError, type ResumeFileStorage, unavailableResumeFileStorage } from './storage';
import type { ContentSource, ResumeListResponse, ResumeSummary, ResumeVersionDetail, UploadVersionMetadata } from './types';

function now(): Date { return new Date(); }

function offsetFromCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  const offset = Number(Buffer.from(cursor, 'base64url').toString());
  return Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
}

function cursorForOffset(offset: number): string {
  return Buffer.from(String(offset)).toString('base64url');
}

export class PostgresResumeRepository implements ResumeRepository {
  constructor(
    private readonly storage: ResumeFileStorage = unavailableResumeFileStorage,
  ) {}

  async create(owner: OwnerContext, label: string): Promise<ResumeSummary> {
    const time = now();
    const id = createOpaqueId('resume');
    await getDatabase().transaction(async (transaction) => {
      await transaction.insert(resumes).values({ id, ownerId: owner.ownerId, label, kind: 'uploaded', createdAt: time, updatedAt: time });
      await transaction.insert(resumeAuditEvents).values({ id: createOpaqueId('audit'), resumeId: id, ownerId: owner.ownerId, eventType: 'resume_created', createdAt: time });
    });
    return { id, label, createdAt: time.toISOString(), updatedAt: time.toISOString(), latestVersion: null };
  }

  async archive(owner: OwnerContext, resumeId: string): Promise<boolean> {
    return getDatabase().transaction(async transaction => {
      const time = now();
      const [archived] = await transaction.update(resumes).set({ archivedAt: time, updatedAt: time })
        .where(and(eq(resumes.id, resumeId), eq(resumes.ownerId, owner.ownerId), isNull(resumes.archivedAt)))
        .returning({ id: resumes.id });
      if (!archived) return false;
      await transaction.insert(resumeAuditEvents).values({ id: createOpaqueId('audit'), resumeId, ownerId: owner.ownerId, eventType: 'resume_archived', createdAt: time });
      return true;
    });
  }

  async list(owner: OwnerContext, query: PaginationQuery): Promise<ResumeListResponse> {
    const offset = offsetFromCursor(query.cursor);
    const ordering = query.direction === 'asc' ? asc(resumes.createdAt) : desc(resumes.createdAt);
    const rows = await getDatabase()
      .select({ id: resumes.id, label: resumes.label, createdAt: resumes.createdAt, updatedAt: resumes.updatedAt })
      .from(resumes)
      .where(and(eq(resumes.ownerId, owner.ownerId), isNull(resumes.archivedAt)))
      .orderBy(ordering)
      .limit(query.limit + 1)
      .offset(offset);
    const pageRows = rows.slice(0, query.limit);
    const summaries = await Promise.all(pageRows.map(async (resume) => {
      const [latest] = await getDatabase()
        .select({ versionId: resumeVersions.id, version: resumeVersions.version, extractionStatus: resumeVersions.extractionStatus, reviewStatus: resumeVersions.reviewStatus, versionCreatedAt: resumeVersions.createdAt })
        .from(resumeVersions)
        .where(eq(resumeVersions.resumeId, resume.id))
        .orderBy(desc(resumeVersions.version))
        .limit(1);
      return mapResumeSummary({ ...resume, versionId: latest?.versionId ?? null, version: latest?.version ?? null, extractionStatus: latest?.extractionStatus ?? null, reviewStatus: latest?.reviewStatus ?? null, versionCreatedAt: latest?.versionCreatedAt ?? null });
    }));
    return { data: summaries, page: { nextCursor: rows.length > query.limit ? cursorForOffset(offset + query.limit) : null, limit: query.limit } };
  }

  async upload(owner: OwnerContext, resumeId: string, metadata: UploadVersionMetadata, bytes: Uint8Array, source?: { versionId: string; revision: string }): Promise<ResumeVersionDetail> {
    this.validateFile(metadata, bytes);
    const fileChecksum = checksum(bytes);
    const [parent] = await getDatabase()
      .select({ id: resumes.id })
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.ownerId, owner.ownerId), isNull(resumes.archivedAt)))
      .limit(1);
    if (!parent) throw new ResumeError('not_found');

    const versionId = createOpaqueId('version');
    let storageKey: string;
    try {
      ({ storageKey } = await this.storage.put({ ownerId: owner.ownerId, resumeId, versionId, bytes, mimeType: metadata.mimeType }));
    } catch (error) {
      if (error instanceof ResumeStorageUnavailableError) throw new ResumeError('extraction_unavailable');
      throw new ResumeError('extraction_unavailable');
    }

    try {
      return await getDatabase().transaction(async (transaction) => {
        const [parent] = await transaction.select({ id: resumes.id })
          .from(resumes)
          .where(and(eq(resumes.id, resumeId), eq(resumes.ownerId, owner.ownerId), isNull(resumes.archivedAt)))
          .for('update');
        if (!parent) throw new ResumeError('not_found');
        if (source) {
          const [original] = await transaction.select({ revision: resumeVersions.revision, extractionStatus: resumeVersions.extractionStatus })
            .from(resumeVersions).where(and(eq(resumeVersions.id, source.versionId), eq(resumeVersions.resumeId, resumeId))).for('update');
          if (!original) throw new ResumeError('not_found');
          if (original.revision !== source.revision || original.extractionStatus !== 'ready') throw new ResumeError('conflict');
        }
        const [latest] = await transaction.select({ version: resumeVersions.version })
          .from(resumeVersions).where(eq(resumeVersions.resumeId, resumeId)).orderBy(desc(resumeVersions.version)).limit(1);
        const time = now();
        const version = (latest?.version ?? 0) + 1;
        const row = { id: versionId, resumeId, version, parsedText: null, editedText: null, source: 'parsed', extractionStatus: 'queued', extractionFailureCategory: null, reviewStatus: 'not_ready', reviewedAt: null, revision: createRevision(), createdAt: time, updatedAt: time };
        await transaction.insert(resumeVersions).values(row);
        await transaction.insert(resumeFiles).values({ id: createOpaqueId('file'), versionId, filename: metadata.filename, mimeType: metadata.mimeType, checksum: fileChecksum, byteSize: BigInt(bytes.byteLength), storageKey, uploadedAt: time });
        await transaction.insert(resumeExtractionJobs).values({ id: createOpaqueId('job'), versionId, status: 'queued', attempts: 0, createdAt: time, updatedAt: time });
        await transaction.update(resumes).set({ updatedAt: time }).where(eq(resumes.id, resumeId));
        await transaction.insert(resumeAuditEvents).values({ id: createOpaqueId('audit'), resumeId, versionId, ownerId: owner.ownerId, eventType: 'version_uploaded', createdAt: time });
        return mapResumeVersion({ ...row, filename: metadata.filename, mimeType: metadata.mimeType, byteSize: BigInt(bytes.byteLength), checksum: fileChecksum, uploadedAt: time });
      });
    } catch (error) {
      await this.storage.remove(storageKey).catch(() => undefined);
      throw error;
    }
  }

  async reprocess(owner: OwnerContext, resumeId: string, versionId: string, expectedRevision: string): Promise<ResumeVersionDetail> {
    const [source] = await getDatabase()
      .select({ revision: resumeVersions.revision, extractionStatus: resumeVersions.extractionStatus, filename: resumeFiles.filename, mimeType: resumeFiles.mimeType, byteSize: resumeFiles.byteSize, checksum: resumeFiles.checksum, storageKey: resumeFiles.storageKey })
      .from(resumeVersions)
      .innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
      .innerJoin(resumeFiles, eq(resumeFiles.versionId, resumeVersions.id))
      .where(and(eq(resumeVersions.id, versionId), eq(resumeVersions.resumeId, resumeId), eq(resumes.ownerId, owner.ownerId), isNull(resumes.archivedAt)));
    if (!source) throw new ResumeError('not_found');
    if (source.revision !== expectedRevision || source.extractionStatus !== 'ready') throw new ResumeError('conflict');
    const metadata = uploadVersionMetadataSchema.safeParse({ filename: source.filename, mimeType: source.mimeType, byteSize: Number(source.byteSize) });
    if (!metadata.success) throw new ResumeError('extraction_unavailable');
    let bytes: Uint8Array;
    try {
      bytes = await this.storage.read(source.storageKey);
    } catch {
      throw new ResumeError('extraction_unavailable');
    }
    if (checksum(bytes) !== source.checksum) throw new ResumeError('extraction_unavailable');
    return this.upload(owner, resumeId, metadata.data, bytes, { versionId, revision: expectedRevision });
  }

  async listVersions(owner: OwnerContext, resumeId: string): Promise<ResumeVersionDetail[]> {
    const [parent] = await getDatabase().select({ id: resumes.id }).from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.ownerId, owner.ownerId), isNull(resumes.archivedAt)))
      .limit(1);
    if (!parent) throw new ResumeError('not_found');

    const rows = await getDatabase()
      .select({ id: resumeVersions.id, resumeId: resumeVersions.resumeId, version: resumeVersions.version, filename: resumeFiles.filename, mimeType: resumeFiles.mimeType, byteSize: resumeFiles.byteSize, checksum: resumeFiles.checksum, uploadedAt: resumeFiles.uploadedAt, extractionStatus: resumeVersions.extractionStatus, reviewStatus: resumeVersions.reviewStatus, extractionFailureCategory: resumeVersions.extractionFailureCategory, parsedText: resumeVersions.parsedText, editedText: resumeVersions.editedText, source: resumeVersions.source, revision: resumeVersions.revision, reviewedAt: resumeVersions.reviewedAt, createdAt: resumeVersions.createdAt, updatedAt: resumeVersions.updatedAt })
      .from(resumeVersions)
      .innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
      .innerJoin(resumeFiles, eq(resumeFiles.versionId, resumeVersions.id))
      .where(and(eq(resumeVersions.resumeId, resumeId), eq(resumes.ownerId, owner.ownerId), isNull(resumes.archivedAt)))
      .orderBy(desc(resumeVersions.version));
    return rows.map(mapResumeVersion);
  }

  async detailFor(owner: OwnerContext, resumeId: string, versionId: string): Promise<ResumeVersionDetail> {
    const row = await this.versionRow(owner, resumeId, versionId);
    if (!row) throw new ResumeError('not_found');
    return mapResumeVersion(row);
  }

  async retryExtraction(owner: OwnerContext, resumeId: string, versionId: string): Promise<ResumeVersionDetail> {
    return getDatabase().transaction(async transaction => {
      const [parent] = await transaction.select({ id: resumes.id }).from(resumes)
        .where(and(eq(resumes.id, resumeId), eq(resumes.ownerId, owner.ownerId), isNull(resumes.archivedAt))).for('update');
      if (!parent) throw new ResumeError('not_found');
      const time = now();
      const [job] = await transaction.update(resumeExtractionJobs)
        .set({ status: 'queued', attempts: 0, manualRetries: sql`${resumeExtractionJobs.manualRetries} + 1`, lockedAt: null, lockedBy: null, leaseToken: null, parserRequestId: null, leaseExpiresAt: null, nextAttemptAt: null, cancelledAt: null, failureCategory: null, updatedAt: time })
        .where(and(
          eq(resumeExtractionJobs.versionId, versionId),
          eq(resumeExtractionJobs.status, 'failed'),
          sql`${resumeExtractionJobs.manualRetries} < ${MAX_MANUAL_RETRIES}`,
          sql`${resumeExtractionJobs.failureCategory} IN ('processing_unavailable', 'transient_parser_failure')`,
          sql`EXISTS (SELECT 1 FROM resume_versions v JOIN resumes r ON r.id = v.resume_id WHERE v.id = ${resumeExtractionJobs.versionId} AND v.resume_id = ${resumeId} AND v.extraction_status = 'failed' AND v.extraction_failure_category = ${resumeExtractionJobs.failureCategory} AND r.owner_id = ${owner.ownerId} AND r.archived_at IS NULL)`,
        )).returning({ id: resumeExtractionJobs.id });
      if (!job) {
        await this.requireOwnedVersion(transaction, owner, resumeId, versionId, true);
        throw new ResumeError('conflict');
      }
      const updated = await transaction.update(resumeVersions)
        .set({ extractionStatus: 'queued', extractionFailureCategory: null, updatedAt: time })
        .where(and(eq(resumeVersions.id, versionId), eq(resumeVersions.resumeId, resumeId), eq(resumeVersions.extractionStatus, 'failed')))
        .returning({ id: resumeVersions.id });
      if (updated.length !== 1) throw new ResumeError('conflict');
      const row = await this.versionRow(owner, resumeId, versionId, transaction);
      if (!row) throw new ResumeError('not_found');
      return mapResumeVersion(row);
    });
  }

  async updateContent(owner: OwnerContext, resumeId: string, versionId: string, text: string, source: ContentSource, expectedRevision: string): Promise<ResumeVersionDetail> {
    return getDatabase().transaction(async (transaction) => {
      const time = now();
      const nextRevision = createRevision();
      const content = source === 'parsed' ? { parsedText: text } : { editedText: text };
      const updated = await transaction.update(resumeVersions).set({ ...content, source, reviewStatus: 'needs_review', reviewedAt: null, revision: nextRevision, updatedAt: time })
        .where(and(eq(resumeVersions.id, versionId), eq(resumeVersions.resumeId, resumeId), eq(resumeVersions.extractionStatus, 'ready'), eq(resumeVersions.revision, expectedRevision), sql`EXISTS (SELECT 1 FROM resumes WHERE resumes.id = ${resumeVersions.resumeId} AND resumes.owner_id = ${owner.ownerId})`))
        .returning();
      if (updated.length === 0) await this.requireOwnedVersion(transaction, owner, resumeId, versionId, true);
      if (updated.length === 0) throw new ResumeError('conflict');
      await transaction.insert(resumeAuditEvents).values({ id: createOpaqueId('audit'), resumeId, versionId, ownerId: owner.ownerId, eventType: 'content_updated', createdAt: time });
      const row = await this.versionRow(owner, resumeId, versionId, transaction);
      if (!row) throw new ResumeError('not_found');
      return mapResumeVersion(row);
    });
  }

  async review(owner: OwnerContext, resumeId: string, versionId: string, expectedRevision: string): Promise<ResumeVersionDetail> {
    return getDatabase().transaction(async (transaction) => {
      const time = now();
      const updated = await transaction.update(resumeVersions).set({ reviewStatus: 'reviewed', reviewedAt: time, updatedAt: time })
        .where(and(eq(resumeVersions.id, versionId), eq(resumeVersions.resumeId, resumeId), eq(resumeVersions.extractionStatus, 'ready'), eq(resumeVersions.revision, expectedRevision), sql`EXISTS (SELECT 1 FROM resumes WHERE resumes.id = ${resumeVersions.resumeId} AND resumes.owner_id = ${owner.ownerId})`))
        .returning();
      if (updated.length === 0) await this.requireOwnedVersion(transaction, owner, resumeId, versionId, true);
      if (updated.length === 0) throw new ResumeError('conflict');
      await transaction.insert(resumeAuditEvents).values({ id: createOpaqueId('audit'), resumeId, versionId, ownerId: owner.ownerId, eventType: 'content_reviewed', createdAt: time });
      const row = await this.versionRow(owner, resumeId, versionId, transaction);
      if (!row) throw new ResumeError('not_found');
      return mapResumeVersion(row);
    });
  }

  async exportContent(owner: OwnerContext, resumeId: string, versionId: string, expectedRevision: string): Promise<{ filename: string; text: string }> {
    const row = await this.versionRow(owner, resumeId, versionId);
    if (!row) throw new ResumeError('not_found');
    if (row.extractionStatus !== 'ready' || row.reviewStatus !== 'reviewed' || row.revision !== expectedRevision) throw new ResumeError('conflict');
    const text = row.source === 'owner_edit' ? row.editedText : row.parsedText;
    if (!text) throw new ResumeError('conflict');
    return { filename: row.filename, text };
  }

  private validateFile(metadata: UploadVersionMetadata, bytes: Uint8Array): void {
    if (bytes.byteLength > MAX_UPLOAD_BYTES || bytes.byteLength !== metadata.byteSize) throw new ResumeError('upload_too_large');
    const pdf = bytes.length >= 5 && new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-';
    const docx = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
    if ((metadata.mimeType === 'application/pdf' && !pdf) || (metadata.mimeType.includes('wordprocessingml') && !docx)) throw new ResumeError('invalid_file_signature');
  }

  private async requireOwnedVersion(transaction: ReturnType<typeof getDatabase>, owner: OwnerContext, resumeId: string, versionId: string, stateFailureIsConflict: boolean): Promise<void> {
    const row = await this.versionRow(owner, resumeId, versionId, transaction);
    if (!row) throw new ResumeError('not_found');
    if (stateFailureIsConflict) throw new ResumeError('conflict');
  }

  private async versionRow(owner: OwnerContext, resumeId: string, versionId: string, database = getDatabase()): Promise<{
    id: string; resumeId: string; version: number; filename: string; mimeType: string; byteSize: bigint; checksum: string; uploadedAt: Date;
    extractionStatus: string; reviewStatus: string; extractionFailureCategory: string | null; parsedText: string | null; editedText: string | null; source: string; revision: string; reviewedAt: Date | null; createdAt: Date; updatedAt: Date;
  } | undefined> {
    const [row] = await database.select({ id: resumeVersions.id, resumeId: resumeVersions.resumeId, version: resumeVersions.version, filename: resumeFiles.filename, mimeType: resumeFiles.mimeType, byteSize: resumeFiles.byteSize, checksum: resumeFiles.checksum, uploadedAt: resumeFiles.uploadedAt, extractionStatus: resumeVersions.extractionStatus, reviewStatus: resumeVersions.reviewStatus, extractionFailureCategory: resumeVersions.extractionFailureCategory, parsedText: resumeVersions.parsedText, editedText: resumeVersions.editedText, source: resumeVersions.source, revision: resumeVersions.revision, reviewedAt: resumeVersions.reviewedAt, createdAt: resumeVersions.createdAt, updatedAt: resumeVersions.updatedAt })
      .from(resumeVersions).innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id)).innerJoin(resumeFiles, eq(resumeFiles.versionId, resumeVersions.id))
      .where(and(eq(resumeVersions.id, versionId), eq(resumeVersions.resumeId, resumeId), eq(resumes.ownerId, owner.ownerId), isNull(resumes.archivedAt)));
    return row;
  }
}
