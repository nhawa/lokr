import { getExtensionJobRepository } from '../../../../../../lib/extension/backend';
import { authorizeExtensionRequest, extensionCorsHeaders, preflight, withExtensionCors } from '../../../../../../lib/extension/http';

export const runtime = 'nodejs';

export function OPTIONS(request: Request): Response { return preflight(request); }

export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeExtensionRequest(request);
  if (owner instanceof Response) return withExtensionCors(request, owner);
  const sourceUrl = new URL(request.url).searchParams.get('source_url');
  if (!sourceUrl || sourceUrl.length > 2048) {
    return Response.json({ detail: 'A valid source_url is required.' }, { status: 400, headers: extensionCorsHeaders(request) });
  }
  let parsed: URL;
  try { parsed = new URL(sourceUrl); } catch {
    return Response.json({ detail: 'A valid source_url is required.' }, { status: 400, headers: extensionCorsHeaders(request) });
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    return Response.json({ detail: 'A valid source_url is required.' }, { status: 400, headers: extensionCorsHeaders(request) });
  }
  try {
    const job = await getExtensionJobRepository().findBySourceUrl(owner.ownerId, sourceUrl);
    return Response.json(job
      ? { exists: true, job, job_url: `/#/jobs/${encodeURIComponent(job.id)}` }
      : { exists: false }, { headers: extensionCorsHeaders(request) });
  } catch {
    return Response.json({ detail: 'Duplicate lookup is unavailable.' }, { status: 503, headers: extensionCorsHeaders(request) });
  }
}
