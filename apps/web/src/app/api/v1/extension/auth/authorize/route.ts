import { randomUUID } from 'node:crypto';

import { authorizeApiRequest } from '../../../../../../lib/api-contract/authorization';
import { extensionAuthorizeSchema } from '../../../../../../lib/extension/contract';
import { getExtensionTokenRepository } from '../../../../../../lib/extension/backend';
import { hashSecret, isExtensionRedirectUri, randomSecret } from '../../../../../../lib/extension/auth';

export const runtime = 'nodejs';

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  try {
    const parsed = extensionAuthorizeSchema.safeParse(await request.json());
    if (!parsed.success || !isExtensionRedirectUri(parsed.data?.redirect_uri ?? '')) {
      return Response.json({ detail: 'Authorization request is invalid.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }
    const code = randomSecret();
    await getExtensionTokenRepository().createCode({
      id: randomUUID(),
      codeHash: hashSecret(code),
      ownerId: owner.ownerId,
      codeChallenge: parsed.data.code_challenge,
      state: parsed.data.state,
      redirectUri: parsed.data.redirect_uri,
      expiresAt: new Date(Date.now() + 5 * 60_000),
    });
    return Response.json({ code, expires_in: 300 }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof SyntaxError) return Response.json({ detail: 'Malformed request.' }, { status: 400 });
    return Response.json({ detail: 'Authorization is unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
