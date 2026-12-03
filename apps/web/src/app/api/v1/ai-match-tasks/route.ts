import { randomUUID } from 'node:crypto';
import { authorizeApiRequest } from '../../../../lib/api-contract/authorization';
import { problem, problemResponse, validationProblem } from '../../../../lib/api-contract/problem';
import { getAiMatchTaskRepository } from '../../../../lib/ai-match/backend';
import { createMatchTaskSchema } from '../../../../lib/ai-match/contract';
import { requestId } from '../../../../lib/resumes/http';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  try { return Response.json({ data: await getAiMatchTaskRepository().list(owner.ownerId) }); }
  catch { return problemResponse(problem('internal_error', requestId())); }
}

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const parsed = createMatchTaskSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(validationProblem(id, parsed.error.issues.map(issue => ({ path: issue.path.join('.') || 'body', code: issue.code, message: issue.message }))));
    const { consent: _consent, ...input } = parsed.data;
    const task = await getAiMatchTaskRepository().create(owner.ownerId, randomUUID(), input);
    return task ? Response.json(task, { status: 201 }) : problemResponse(problem('not_found', id));
  } catch (error) {
    return problemResponse(problem(error instanceof SyntaxError ? 'malformed_request' : 'internal_error', id));
  }
}
