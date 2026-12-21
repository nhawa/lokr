import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { getExtensionTokenRepository } from '../../../../../../lib/extension/backend';
import { allowTokenRequest, hashSecret, isExtensionRedirectUri, pkceChallenge, randomSecret, secretsEqual } from '../../../../../../lib/extension/auth';
import { extensionCorsHeaders, preflight } from '../../../../../../lib/extension/http';

export const runtime = 'nodejs';

const exchangeSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_verifier: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
  state: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
  redirect_uri: z.string().url(),
}).strict();

function invalidGrant(request: Request): Response {
  return Response.json({ error: 'invalid_grant' }, { status: 400, headers: extensionCorsHeaders(request) });
}

export function OPTIONS(request: Request): Response { return preflight(request); }

export async function POST(request: Request): Promise<Response> {
  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
  if (!allowTokenRequest(ip)) return Response.json({ error: 'rate_limited' }, { status: 429, headers: extensionCorsHeaders(request) });
  try {
    const parsed = exchangeSchema.safeParse(await request.json());
    if (!parsed.success || !isExtensionRedirectUri(parsed.data?.redirect_uri ?? '')) return invalidGrant(request);
    const data = parsed.data;
    const code = await getExtensionTokenRepository().consumeCode(hashSecret(data.code));
    if (!code || code.redirectUri !== data.redirect_uri || !secretsEqual(code.state, data.state) || !secretsEqual(code.codeChallenge, pkceChallenge(data.code_verifier))) return invalidGrant(request);

    const accessToken = randomSecret();
    const refreshToken = randomSecret();
    const familyId = randomUUID();
    const now = Date.now();
    await getExtensionTokenRepository().createPair(
      { id: randomUUID(), tokenHash: hashSecret(accessToken), ownerId: code.ownerId, familyId, expiresAt: new Date(now + 15 * 60_000) },
      { id: randomUUID(), tokenHash: hashSecret(refreshToken), ownerId: code.ownerId, familyId, expiresAt: new Date(now + 30 * 24 * 60 * 60_000) },
    );
    return Response.json({ access_token: accessToken, refresh_token: refreshToken, token_type: 'Bearer', expires_in: 900 }, {
      headers: extensionCorsHeaders(request),
    });
  } catch {
    return invalidGrant(request);
  }
}
