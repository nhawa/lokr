import { z } from 'zod';

import { getExtensionTokenRepository } from '../../../../../../lib/extension/backend';
import { hashSecret } from '../../../../../../lib/extension/auth';
import { extensionCorsHeaders, preflight } from '../../../../../../lib/extension/http';

export const runtime = 'nodejs';
const revokeSchema = z.object({ refresh_token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();

export function OPTIONS(request: Request): Response { return preflight(request); }

export async function POST(request: Request): Promise<Response> {
  try {
    let token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1];
    if (!token) {
      const parsed = revokeSchema.safeParse(await request.json());
      if (parsed.success) token = parsed.data.refresh_token;
    }
    if (token) await getExtensionTokenRepository().revokeRefreshToken(hashSecret(token));
  } catch {
    // Revocation is intentionally idempotent for unknown or malformed tokens.
  }
  return new Response(null, { status: 204, headers: extensionCorsHeaders(request) });
}
