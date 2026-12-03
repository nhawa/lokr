import { authorizeApiRequest } from '../../../../../lib/api-contract/authorization';
import { opaqueIdSchema } from '../../../../../lib/api-contract/common';
import { problem, problemResponse, validationProblem } from '../../../../../lib/api-contract/problem';
import { getJobRepository } from '../../../../../lib/jobs/backend';
import { updateJobSchema } from '../../../../../lib/jobs/contract';
import { requestId } from '../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ jobId: string }> };

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { jobId } = await params;
    if (!opaqueIdSchema.safeParse(jobId).success) return problemResponse(problem('not_found', id));
    const parsed = updateJobSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(validationProblem(id, parsed.error.issues.map((issue) => ({
      path: issue.path.join('.') || 'body', code: issue.code, message: issue.message,
    }))));
    const job = await getJobRepository().update(owner.ownerId, jobId, parsed.data);
    return job ? Response.json(job) : problemResponse(problem('not_found', id));
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    return problemResponse(problem('internal_error', id));
  }
}

export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { jobId } = await params;
    if (!opaqueIdSchema.safeParse(jobId).success) return problemResponse(problem('not_found', id));
    const archived = await getJobRepository().archive(owner.ownerId, jobId);
    return archived ? new Response(null, { status: 204 }) : problemResponse(problem('not_found', id));
  } catch {
    return problemResponse(problem('internal_error', id));
  }
}
