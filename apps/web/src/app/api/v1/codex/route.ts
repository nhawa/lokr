import { authorizeApiRequest } from '../../../../lib/api-contract/authorization';
import { CodexRunnerError, getCodexRunnerStatus, runReadOnlyCodexAction } from '../../../../lib/codex/runner';

export const runtime = 'nodejs';

function errorResponse(error: unknown): Response {
  if (error instanceof CodexRunnerError) return Response.json({ detail: error.message, code: error.code }, { status: error.code === 'busy' ? 409 : 503 });
  return Response.json({ detail: 'Codex runner is unavailable.', code: 'unavailable' }, { status: 503 });
}

function localOnly(): Response | undefined {
  let host: string;
  try { host = new URL(process.env.APP_BASE_URL ?? '').hostname.toLowerCase(); } catch { return new Response(null, { status: 404 }); }
  if (host === '127.0.0.1' || host === 'localhost' || host === '[::1]') return undefined;
  return new Response(null, { status: 404 });
}

export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const denied = localOnly();
  if (denied) return denied;
  try {
      return Response.json(await getCodexRunnerStatus());
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const denied = localOnly();
  if (denied) return denied;
  try {
      return Response.json(await runReadOnlyCodexAction());
  } catch (error) { return errorResponse(error); }
}
