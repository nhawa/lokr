import { randomUUID } from 'node:crypto';

import { authorizeApiRequest } from '../../../../lib/api-contract/authorization';
import { problem, problemResponse, validationProblem } from '../../../../lib/api-contract/problem';
import { getJobRepository } from '../../../../lib/jobs/backend';
import { jobSchema } from '../../../../lib/jobs/contract';
import { requestId } from '../../../../lib/resumes/http';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    return Response.json({ data: await getJobRepository().list(owner.ownerId) });
  } catch {
    return problemResponse(problem('internal_error', id));
  }
}

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const parsed = jobSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(validationProblem(id, parsed.error.issues.map((issue) => ({
      path: issue.path.join('.') || 'body', code: issue.code, message: issue.message,
    }))));
    const job = await getJobRepository().create(owner.ownerId, randomUUID(), parsed.data);
    return Response.json(job, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    return problemResponse(problem('internal_error', id));
  }
}
