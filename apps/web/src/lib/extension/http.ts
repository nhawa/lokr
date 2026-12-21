import { authorizeApiRequest } from '../api-contract/authorization';
import { getExtensionTokenRepository } from './backend';
import { hashSecret } from './auth';

export function extensionCorsHeaders(request: Request): Headers {
  const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
  const origin = request.headers.get('origin') ?? '';
  if (/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  }
  return headers;
}

export function preflight(request: Request): Response {
  return new Response(null, { status: 204, headers: extensionCorsHeaders(request) });
}
export class PayloadTooLargeError extends Error {}

export async function readBoundedJson(request: Request, maxBytes = 256 * 1024): Promise<unknown> {
  const declaredSize = Number(request.headers.get('content-length') ?? 0);
  if (declaredSize > maxBytes) throw new PayloadTooLargeError();
  if (!request.body) throw new SyntaxError('Request body is empty.');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        throw new PayloadTooLargeError();
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } finally {
    reader.releaseLock();
  }
}

export async function authorizeExtensionRequest(request: Request): Promise<{ ownerId: string } | Response> {
  const header = request.headers.get('authorization');
  if (header) {
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header);
    if (!match) return Response.json({ detail: 'Authentication required.' }, { status: 401, headers: extensionCorsHeaders(request) });
    const ownerId = await getExtensionTokenRepository().ownerForAccessToken(hashSecret(match[1]));
    return ownerId
      ? { ownerId }
      : Response.json({ detail: 'Authentication required.' }, { status: 401, headers: extensionCorsHeaders(request) });
  }
  return authorizeApiRequest(request);
}

export function withExtensionCors(request: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of extensionCorsHeaders(request)) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
