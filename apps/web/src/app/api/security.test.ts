import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => request.headers.get('cookie') === 'session=valid' ? { ownerId: 'owner_authenticated' } : null,
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));

import { POST as pdf } from './resume-pdf/route';
import { GET as connections, PUT as saveConnection } from './v1/ai-connections/route';
import { GET as codexStatus, POST as codexRun } from './v1/codex/route';
import { POST as createJob } from './v1/cv-enrichment-jobs/route';
import { POST as cancelJob } from './v1/cv-enrichment-jobs/[jobId]/cancel/route';
import { POST as manifest } from './v1/cv-enrichment-jobs/local-import-manifest/route';
import { POST as localImport } from './v1/cv-enrichment-jobs/local-import/route';
import { GET as resumes, POST as createResume } from './v1/resumes/route';
import { GET as versions, POST as upload } from './v1/resumes/[resumeId]/versions/route';
import { GET as version } from './v1/resumes/[resumeId]/versions/[versionId]/route';
import { GET as artifacts } from './v1/resumes/[resumeId]/versions/[versionId]/cv-enrichment-artifacts/route';
import { POST as reviewArtifact } from './v1/resumes/[resumeId]/versions/[versionId]/cv-enrichment-artifacts/[artifactId]/review/route';
import { PATCH as content } from './v1/resumes/[resumeId]/versions/[versionId]/content/route';
import { POST as exportVersion } from './v1/resumes/[resumeId]/versions/[versionId]/export/route';
import { POST as retry } from './v1/resumes/[resumeId]/versions/[versionId]/retry/route';
import { POST as review } from './v1/resumes/[resumeId]/versions/[versionId]/review/route';

const context = { params: Promise.resolve({ resumeId: 'resume_12345678', versionId: 'version_12345678', artifactId: 'artifact_12345678', jobId: 'job_12345678' }) };
const routes: ReadonlyArray<readonly [string, string, (request: Request, ctx: typeof context) => Promise<Response>]> = [
  ['pdf', 'POST', pdf], ['connections', 'GET', connections], ['save connection', 'PUT', saveConnection],
  ['codex status', 'GET', codexStatus], ['codex run', 'POST', codexRun], ['create job', 'POST', createJob],
  ['cancel job', 'POST', cancelJob], ['manifest', 'POST', manifest], ['local import', 'POST', localImport],
  ['resumes', 'GET', resumes], ['create resume', 'POST', createResume], ['versions', 'GET', versions],
  ['upload', 'POST', upload], ['version', 'GET', version], ['artifacts', 'GET', artifacts],
  ['review artifact', 'POST', reviewArtifact], ['content', 'PATCH', content], ['export', 'POST', exportVersion],
  ['retry', 'POST', retry], ['review', 'POST', review],
];

describe('API authorization', () => {
  it.each(routes)('%s rejects an unauthenticated spoofed owner header', async (_name, method, handler) => {
    const request = new Request('http://localhost/api/test', { method, headers: { origin: 'http://localhost', 'x-lokr-owner-id': 'owner_authenticated' } });
    expect((await handler(request, context)).status).toBe(401);
  });

  it.each(routes.filter(([, method]) => method !== 'GET'))('%s rejects cross-origin authenticated writes', async (_name, method, handler) => {
    const request = new Request('http://localhost/api/test', { method, headers: { origin: 'https://attacker.example', cookie: 'session=valid' } });
    expect((await handler(request, context)).status).toBe(403);
  });
});
