import { authenticateRequest, isTrustedOrigin } from '../auth/server';

export async function authorizeApiRequest(request: Request): Promise<{ ownerId: string } | Response> {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !isTrustedOrigin(request)) {
    return Response.json({ detail: 'Forbidden.' }, { status: 403 });
  }
  const owner = await authenticateRequest(request);
  return owner ?? Response.json({ detail: 'Authentication required.' }, { status: 401 });
}
