import { z } from 'zod';
import { authorizeApiRequest } from '../../../../../lib/api-contract/authorization';
import { tailoringDiagnosticSchema } from '../../../../../lib/tailoring/contract';

const bodySchema = z.object({ diagnostic: tailoringDiagnosticSchema }).strict();

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ detail: 'Invalid request.' }, { status: 400 }); }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return Response.json({ detail: 'Invalid request.' }, { status: 400 });
  console.warn('[Tailored CV] Invalid provider response', { diagnostic: parsed.data.diagnostic });
  return new Response(null, { status: 204 });
}
