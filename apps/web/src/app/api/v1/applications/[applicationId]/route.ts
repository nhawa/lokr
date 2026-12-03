import { authorizeApiRequest } from '../../../../../lib/api-contract/authorization';
import { opaqueIdSchema } from '../../../../../lib/api-contract/common';
import { problem, problemResponse, validationProblem } from '../../../../../lib/api-contract/problem';
import { getApplicationRepository } from '../../../../../lib/applications/backend';
import { updateApplicationSchema } from '../../../../../lib/applications/contract';
import { requestId } from '../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ applicationId: string }> };

export async function GET(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { applicationId } = await params;
    if (!opaqueIdSchema.safeParse(applicationId).success) return problemResponse(problem('not_found', id));
    const application = await getApplicationRepository().get(owner.ownerId, applicationId);
    return application ? Response.json(application) : problemResponse(problem('not_found', id));
  } catch {
    return problemResponse(problem('internal_error', id));
  }
}

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { applicationId } = await params;
    if (!opaqueIdSchema.safeParse(applicationId).success) return problemResponse(problem('not_found', id));
    const parsed = updateApplicationSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(validationProblem(id, parsed.error.issues.map((issue) => ({ path: issue.path.join('.') || 'body', code: issue.code, message: issue.message }))));
    const application = await getApplicationRepository().update(owner.ownerId, applicationId, parsed.data);
    return application ? Response.json(application) : problemResponse(problem('not_found', id));
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    return problemResponse(problem('internal_error', id));
  }
}
