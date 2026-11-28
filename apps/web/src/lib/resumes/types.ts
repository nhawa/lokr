import type {
  ResumeListResponse as ContractResumeListResponse,
  ResumeSummary as ContractResumeSummary,
  ResumeVersionDetail as ContractResumeVersionDetail,
  UploadVersionMetadata as ContractUploadVersionMetadata,
} from '../api-contract/resumes';

export type ExtractionStatus = 'queued' | 'processing' | 'ready' | 'failed';
export type ReviewStatus = 'not_ready' | 'needs_review' | 'reviewed';
export type ExtractionFailureCategory = 'unsupported_document' | 'unreadable_document' | 'processing_unavailable';
export type ContentSource = 'parsed' | 'owner_edit';
export type ResumeSummary = ContractResumeSummary;
export type ResumeListResponse = ContractResumeListResponse;
export type ResumeVersionDetail = ContractResumeVersionDetail;
export type UploadVersionMetadata = ContractUploadVersionMetadata;
