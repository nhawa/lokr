import { authorizeApiRequest } from '../../../../lib/api-contract/authorization';
import { createResumeRequestSchema, resumeListQuerySchema } from '../../../../lib/api-contract/resumes';
import { getResumeBackend } from '../../../../lib/resumes/backend';
import { requestId, resumeErrorResponse, validationResponse } from '../../../../lib/resumes/http';
import { problem, problemResponse } from '../../../../lib/api-contract/problem';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const parsed = resumeListQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return validationResponse(id, parsed.error);
    return Response.json(await (await getResumeBackend()).list(owner, parsed.data));
  } catch (error) { return resumeErrorResponse(error, id); }
}

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const body: unknown = await request.json().catch(() => undefined);
    const parsed = createResumeRequestSchema.safeParse(body);
    if (!parsed.success) return validationResponse(id, parsed.error);
    return Response.json(await (await getResumeBackend()).create(owner, parsed.data.label), { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    return resumeErrorResponse(error, id);
  }
}
