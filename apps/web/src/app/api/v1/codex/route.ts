import { CodexRunnerError, getCodexRunnerStatus, runReadOnlyCodexAction } from '../../../../lib/codex/runner';
import { ownerFromRequest } from '../../../../lib/resumes/backend';

export const runtime = 'nodejs';

function errorResponse(error: unknown): Response {
  if (error instanceof CodexRunnerError) return Response.json({ detail: error.message, code: error.code }, { status: error.code === 'busy' ? 409 : 503 });
  return Response.json({ detail: 'Codex runner is unavailable.', code: 'unavailable' }, { status: 503 });
}

function localOnly(request: Request): Response | undefined {
  const host = request.headers.get('host')?.replace(/:\d+$/, '').toLowerCase();
  if (host === '127.0.0.1' || host === 'localhost' || host === '[::1]') return undefined;
  return new Response(null, { status: 404 });
}

export async function GET(request: Request): Promise<Response> {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    ownerFromRequest(request);
    return Response.json(await getCodexRunnerStatus());
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request): Promise<Response> {
  const denied = localOnly(request);
  if (denied) return denied;
  try {
    ownerFromRequest(request);
    return Response.json(await runReadOnlyCodexAction());
  } catch (error) { return errorResponse(error); }
}
