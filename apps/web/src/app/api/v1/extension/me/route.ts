import { authorizeExtensionRequest, extensionCorsHeaders, preflight, withExtensionCors } from '../../../../../lib/extension/http';

export const runtime = 'nodejs';

export function OPTIONS(request: Request): Response { return preflight(request); }

export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeExtensionRequest(request);
  if (owner instanceof Response) return withExtensionCors(request, owner);
  return Response.json({ owner: { id: owner.ownerId } }, { headers: extensionCorsHeaders(request) });
}
