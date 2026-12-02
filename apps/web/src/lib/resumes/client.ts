import type { ResumeListResponse, ResumeSummary, ResumeVersionDetail } from '../api-contract/resumes';

const ownerStorageKey = 'lokr.resume-owner-id';
const apiRoot = '/api/v1/resumes';

export class ResumeApiError extends Error {
  constructor(message: string, public readonly status?: number) { super(message); }
}

function ownerId(): string {
  const generated = `owner_${crypto.randomUUID().replaceAll('-', '')}`;
  const existing = window.localStorage.getItem(ownerStorageKey);
  if (existing && /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(existing)) return existing;
  window.localStorage.setItem(ownerStorageKey, generated);
  return generated;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('x-lokr-owner-id', ownerId());
  const response = await fetch(`${apiRoot}${path}`, { ...init, headers });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const detail = body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string' ? body.detail : 'Resume request could not be completed.';
    throw new ResumeApiError(detail, response.status);
  }
  return response.json() as Promise<T>;
}

export async function listResumes(): Promise<ResumeSummary[]> {
  const resumes: ResumeSummary[] = [];
  let cursor: string | null = null;
  do {
    const page: ResumeListResponse = await request(cursor ? `?${new URLSearchParams({ cursor })}` : '');
    resumes.push(...page.data);
    cursor = page.page.nextCursor;
  } while (cursor);
  return resumes;
}
export async function listVersions(resumeId: string): Promise<ResumeVersionDetail[]> {
  return (await request<{ data: ResumeVersionDetail[] }>(`/${resumeId}/versions`)).data;
}
export function getVersion(resumeId: string, versionId: string): Promise<ResumeVersionDetail> {
  return request(`/${resumeId}/versions/${versionId}`);
}
export function retryExtraction(resumeId: string, versionId: string): Promise<ResumeVersionDetail> {
  return request(`/${resumeId}/versions/${versionId}/retry`, { method: 'POST' });
}
export async function waitForExtraction(resumeId: string, versionId: string, options: { intervalMs?: number; timeoutMs?: number } = {}): Promise<ResumeVersionDetail> {
  const intervalMs = options.intervalMs ?? 1_000;
  const timeoutMs = options.timeoutMs ?? 60_000;
  const deadline = Date.now() + timeoutMs;
  let version = await getVersion(resumeId, versionId);

  while (version.extractionStatus === 'queued' || version.extractionStatus === 'processing') {
    if (Date.now() >= deadline) return version;
    await new Promise<void>(function resolveAfterInterval(resolve) { window.setTimeout(resolve, intervalMs); });
    version = await getVersion(resumeId, versionId);
  }

  return version;
}
export function createResume(label: string): Promise<ResumeSummary> {
  return request('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label }) });
}
export function uploadVersion(resumeId: string, file: File): Promise<ResumeVersionDetail> {
  const form = new FormData();
  form.set('file', file);
  form.set('filename', file.name);
  form.set('mimeType', file.type);
  form.set('byteSize', String(file.size));
  return request(`/${resumeId}/versions`, { method: 'POST', body: form });
}
export function saveVersionContent(resumeId: string, versionId: string, text: string, revision: string): Promise<ResumeVersionDetail> {
  return request(`/${resumeId}/versions/${versionId}/content`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, source: 'owner_edit', revision }) });
}
export function reviewVersion(resumeId: string, versionId: string, revision: string): Promise<ResumeVersionDetail> {
  return request(`/${resumeId}/versions/${versionId}/review`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, confirm: true }) });
}
