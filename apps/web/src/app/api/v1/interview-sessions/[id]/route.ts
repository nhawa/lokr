import { authorizeApiRequest } from '../../../../../lib/api-contract/authorization';
import { opaqueIdSchema } from '../../../../../lib/api-contract/common';
import { problem, problemResponse, validationProblem } from '../../../../../lib/api-contract/problem';
import { getInterviewSessionRepository } from '../../../../../lib/interview/backend';
import { updateInterviewSessionSchema } from '../../../../../lib/interview/contract';
import { requestId } from '../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };
export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const requestIdentifier = requestId();
  try {
    const { id } = await params;
    if (!opaqueIdSchema.safeParse(id).success) return problemResponse(problem('not_found', requestIdentifier));
    const parsed = updateInterviewSessionSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(validationProblem(requestIdentifier, parsed.error.issues.slice(0, 100).map(issue => ({ path: issue.path.join('.') || 'body', code: issue.code, message: issue.message }))));
    const session = await getInterviewSessionRepository().updateAnswers(owner.ownerId, id, parsed.data.answers);
    if (session === 'session_not_active') return problemResponse(problem('conflict', requestIdentifier, { detail: 'This session is no longer active.' }));
    if (session === 'invalid_answers') return problemResponse(validationProblem(requestIdentifier, [{ path: 'answers', code: 'invalid_length', message: 'Provide one answer per question.' }]));
    return session ? Response.json(session) : problemResponse(problem('not_found', requestIdentifier));
  } catch (error) { return problemResponse(problem(error instanceof SyntaxError ? 'malformed_request' : 'internal_error', requestIdentifier)); }
}
export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const requestIdentifier = requestId();
  try {
    const { id } = await params;
    if (!opaqueIdSchema.safeParse(id).success) return problemResponse(problem('not_found', requestIdentifier));
    return await getInterviewSessionRepository().delete(owner.ownerId, id) ? new Response(null, { status: 204 }) : problemResponse(problem('not_found', requestIdentifier));
  } catch { return problemResponse(problem('internal_error', requestIdentifier)); }
}
