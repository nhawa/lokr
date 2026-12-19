import { authorizeApiRequest } from '../../../../../../lib/api-contract/authorization';
import { opaqueIdSchema } from '../../../../../../lib/api-contract/common';
import { problem, problemResponse, validationProblem } from '../../../../../../lib/api-contract/problem';
import { getInterviewSessionRepository } from '../../../../../../lib/interview/backend';
import { saveEvaluationSchema } from '../../../../../../lib/interview/contract';
import { requestId } from '../../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };
export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const identifier = requestId();
  try {
    const { id } = await params;
    if (!opaqueIdSchema.safeParse(id).success) return problemResponse(problem('not_found', identifier));
    const parsed = saveEvaluationSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(validationProblem(identifier, parsed.error.issues.slice(0, 100).map(issue => ({ path: issue.path.join('.') || 'body', code: issue.code, message: issue.message }))));
    const session = await getInterviewSessionRepository().saveEvaluation(owner.ownerId, id, parsed.data.index, parsed.data.evaluation);
    if (session === 'invalid_index') return problemResponse(validationProblem(identifier, [{ path: 'index', code: 'out_of_range', message: 'The question index is out of range.' }]));
    if (session === 'answer_not_submitted' || session === 'session_not_active') return problemResponse(problem('conflict', identifier, { detail: 'This session is no longer active.' }));
    return session ? Response.json(session) : problemResponse(problem('not_found', identifier));
  } catch (error) { return problemResponse(problem(error instanceof SyntaxError ? 'malformed_request' : 'internal_error', identifier)); }
}
