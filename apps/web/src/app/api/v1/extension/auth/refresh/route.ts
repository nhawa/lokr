import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { getExtensionTokenRepository } from '../../../../../../lib/extension/backend';
import { allowTokenRequest, hashSecret, randomSecret } from '../../../../../../lib/extension/auth';
import { extensionCorsHeaders, preflight } from '../../../../../../lib/extension/http';

export const runtime = 'nodejs';
const refreshSchema = z.object({ refresh_token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();

export function OPTIONS(request: Request): Response { return preflight(request); }

export async function POST(request: Request): Promise<Response> {
  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
  if (!allowTokenRequest(ip)) return Response.json({ error: 'rate_limited' }, { status: 429, headers: extensionCorsHeaders(request) });
  try {
    const parsed = refreshSchema.safeParse(await request.json());
    if (!parsed.success) return Response.json({ error: 'invalid_grant' }, { status: 400, headers: extensionCorsHeaders(request) });

    const accessToken = randomSecret();
    const refreshToken = randomSecret();
    const rotated = await getExtensionTokenRepository().rotateRefreshToken(hashSecret(parsed.data.refresh_token),
      { id: randomUUID(), tokenHash: hashSecret(accessToken), ownerId: '', familyId: '', expiresAt: new Date(Date.now() + 15 * 60_000) },
      { id: randomUUID(), tokenHash: hashSecret(refreshToken), ownerId: '', familyId: '', expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60_000) });
    if (!rotated) return Response.json({ error: 'invalid_grant' }, { status: 400, headers: extensionCorsHeaders(request) });
    return Response.json({ access_token: accessToken, refresh_token: refreshToken, token_type: 'Bearer', expires_in: 900 }, {
      headers: extensionCorsHeaders(request),
    });
  } catch {
    return Response.json({ error: 'invalid_grant' }, { status: 400, headers: extensionCorsHeaders(request) });
  }
}
