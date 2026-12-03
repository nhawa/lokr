import { randomUUID } from 'node:crypto';
import { authorizeApiRequest } from '../../../../lib/api-contract/authorization';
import { problem, problemResponse, validationProblem } from '../../../../lib/api-contract/problem';
import { getApplicationRepository } from '../../../../lib/applications/backend';
import { createApplicationSchema } from '../../../../lib/applications/contract';
import { requestId } from '../../../../lib/resumes/http';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    return Response.json({ data: await getApplicationRepository().list(owner.ownerId) });
  } catch {
    return problemResponse(problem('internal_error', id));
  }
}

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const parsed = createApplicationSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(validationProblem(id, parsed.error.issues.map((issue) => ({ path: issue.path.join('.') || 'body', code: issue.code, message: issue.message }))));
    const application = await getApplicationRepository().create(owner.ownerId, randomUUID(), parsed.data);
    return application ? Response.json(application, { status: 201 }) : problemResponse(problem('not_found', id));
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    return problemResponse(problem('internal_error', id));
  }
}
