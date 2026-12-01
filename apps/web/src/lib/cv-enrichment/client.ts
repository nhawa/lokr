import type {
  CvEnrichmentArtifactResponse,
  CvEnrichmentJobResponse,
  CreateCvEnrichmentJob,
  CreateLocalImportManifest,
  LocalImportArtifactResponse,
  LocalImportManifestResponse,
  LocalImportOutput,
  ReviewCvEnrichmentArtifactResponse,
} from './contract';

const ownerStorageKey = 'lokr.resume-owner-id';
const apiRoot = '/api/v1/cv-enrichment-jobs';
const resumeApiRoot = '/api/v1/resumes';

export class CvEnrichmentJobApiError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
  }
}

function ownerId(): string {
  const generated = `owner_${crypto.randomUUID().replaceAll('-', '')}`;
  const existing = window.localStorage.getItem(ownerStorageKey);
  if (existing && /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(existing)) return existing;
  window.localStorage.setItem(ownerStorageKey, generated);
  return generated;
}

async function request<T>(path: string, init: RequestInit, root = apiRoot): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('x-lokr-owner-id', ownerId());
  const response = await fetch(`${root}${path}`, { ...init, headers });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const detail = body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string'
      ? body.detail
      : 'CV enrichment request could not be completed.';
    throw new CvEnrichmentJobApiError(detail, response.status);
  }
  return response.json() as Promise<T>;
}

export function createCvEnrichmentJob(input: CreateCvEnrichmentJob): Promise<CvEnrichmentJobResponse> {
  return request('', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function cancelCvEnrichmentJob(jobId: string): Promise<CvEnrichmentJobResponse> {
  return request(`/${jobId}/cancel`, { method: 'POST' });
}

export function createLocalImportManifest(input: CreateLocalImportManifest): Promise<LocalImportManifestResponse> {
  return request('/local-import-manifest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function importLocalOutput(input: LocalImportOutput): Promise<LocalImportArtifactResponse> {
  return request('/local-import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function listCvEnrichmentArtifacts(
  resumeId: string,
  versionId: string,
): Promise<CvEnrichmentArtifactResponse[]> {
  return request(`/${resumeId}/versions/${versionId}/cv-enrichment-artifacts`, { method: 'GET' }, resumeApiRoot);
}

export function reviewCvEnrichmentArtifact(
  resumeId: string,
  versionId: string,
  artifactId: string,
  action: 'accept' | 'reject',
): Promise<ReviewCvEnrichmentArtifactResponse> {
  return request(`/${resumeId}/versions/${versionId}/cv-enrichment-artifacts/${artifactId}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  }, resumeApiRoot);
}
