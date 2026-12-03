import { randomUUID } from 'node:crypto';
import { authorizeApiRequest } from '../../../../lib/api-contract/authorization';
import { problem, problemResponse, validationProblem } from '../../../../lib/api-contract/problem';
import { getInterviewSessionRepository } from '../../../../lib/interview/backend';
import { createInterviewSessionSchema } from '../../../../lib/interview/contract';
import { requestId } from '../../../../lib/resumes/http';

export const runtime = 'nodejs';
export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  try { return Response.json({ data: await getInterviewSessionRepository().list(owner.ownerId) }); }
  catch { return problemResponse(problem('internal_error', requestId())); }
}
export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const parsed = createInterviewSessionSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(validationProblem(id, parsed.error.issues.slice(0, 100).map(issue => ({ path: issue.path.join('.') || 'body', code: issue.code, message: issue.message }))));
    const { applicationId, model, result } = parsed.data;
    const session = await getInterviewSessionRepository().create(owner.ownerId, randomUUID(), { applicationId, model, result });
    if (session === 'invalid_evidence') return problemResponse(validationProblem(id, [{ path: 'result', code: 'invalid_evidence', message: 'The questions contain invalid evidence.' }]));
    return session ? Response.json(session, { status: 201 }) : problemResponse(problem('not_found', id));
  } catch (error) { return problemResponse(problem(error instanceof SyntaxError ? 'malformed_request' : 'internal_error', id)); }
}
