import { authorizeApiRequest } from '../../../../../lib/api-contract/authorization';
import { opaqueIdSchema } from '../../../../../lib/api-contract/common';
import { problem, problemResponse } from '../../../../../lib/api-contract/problem';
import { getResumeBackend } from '../../../../../lib/resumes/backend';
import { requestId, resumeErrorResponse } from '../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ resumeId: string }> };

export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { resumeId } = await params;
    if (!opaqueIdSchema.safeParse(resumeId).success) return problemResponse(problem('not_found', id));
    const archived = await (await getResumeBackend()).archive(owner, resumeId);
    return archived ? new Response(null, { status: 204 }) : problemResponse(problem('not_found', id));
  } catch (error) { return resumeErrorResponse(error, id); }
}
