import type { PaginationQuery } from '../api-contract/common';
import type {
  ContentSource,
  ResumeListResponse,
  ResumeSummary,
  ResumeVersionDetail,
  UploadVersionMetadata,
} from './types';

export type OwnerContext = Readonly<{ ownerId: string }>;

export interface ResumeRepository {
  create(owner: OwnerContext, label: string): Promise<ResumeSummary>;
  list(owner: OwnerContext, query: PaginationQuery): Promise<ResumeListResponse>;
  archive(owner: OwnerContext, resumeId: string): Promise<boolean>;
  listVersions(owner: OwnerContext, resumeId: string): Promise<ResumeVersionDetail[]>;
  upload(owner: OwnerContext, resumeId: string, metadata: UploadVersionMetadata, bytes: Uint8Array): Promise<ResumeVersionDetail>;
  detailFor(owner: OwnerContext, resumeId: string, versionId: string): Promise<ResumeVersionDetail>;
  retryExtraction(owner: OwnerContext, resumeId: string, versionId: string): Promise<ResumeVersionDetail>;
  reprocess(owner: OwnerContext, resumeId: string, versionId: string, expectedRevision: string): Promise<ResumeVersionDetail>;
  updateContent(owner: OwnerContext, resumeId: string, versionId: string, text: string, source: ContentSource, expectedRevision: string): Promise<ResumeVersionDetail>;
  review(owner: OwnerContext, resumeId: string, versionId: string, expectedRevision: string): Promise<ResumeVersionDetail>;
  exportContent(owner: OwnerContext, resumeId: string, versionId: string, expectedRevision: string): Promise<{ filename: string; text: string }>;
}
