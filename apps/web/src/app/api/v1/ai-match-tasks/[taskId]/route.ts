import { authorizeApiRequest } from '../../../../../lib/api-contract/authorization';
import { opaqueIdSchema } from '../../../../../lib/api-contract/common';
import { problem, problemResponse, validationProblem } from '../../../../../lib/api-contract/problem';
import { getAiMatchTaskRepository } from '../../../../../lib/ai-match/backend';
import { updateMatchTaskSchema } from '../../../../../lib/ai-match/contract';
import { validateMatch } from '../../../../../lib/ai-match/client';
import { requestId } from '../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ taskId: string }> };

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { taskId } = await params;
    if (!opaqueIdSchema.safeParse(taskId).success) return problemResponse(problem('not_found', id));
    const parsed = updateMatchTaskSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(validationProblem(id, parsed.error.issues.map(issue => ({ path: issue.path.join('.') || 'body', code: issue.code, message: issue.message }))));
    const repository = getAiMatchTaskRepository();
    if ('failureCode' in parsed.data) {
      const task = await repository.fail(owner.ownerId, taskId, parsed.data.failureCode);
      if (task) console.warn('[CV match] Task failed', { taskId, failureCode: parsed.data.failureCode, ...(parsed.data.diagnostic ? { diagnostic: parsed.data.diagnostic } : {}) });
      return task ? Response.json(task) : problemResponse(problem('not_found', id));
    }
    const input = await repository.getInput(owner.ownerId, taskId);
    if (!input) return problemResponse(problem('not_found', id));
    let result;
    try { result = validateMatch(parsed.data.result, input.jobDescription, input.resumeText); }
    catch { return problemResponse(validationProblem(id, [{ path: 'result', code: 'invalid_evidence', message: 'The analysis contains invalid evidence.' }])); }
    const task = await repository.complete(owner.ownerId, taskId, { result: { criteria: result.criteria }, score: result.score });
    return task ? Response.json(task) : problemResponse(problem('not_found', id));
  } catch (error) {
    return problemResponse(problem(error instanceof SyntaxError ? 'malformed_request' : 'internal_error', id));
  }
}

export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { taskId } = await params;
    if (!opaqueIdSchema.safeParse(taskId).success) return problemResponse(problem('not_found', id));
    return await getAiMatchTaskRepository().delete(owner.ownerId, taskId)
      ? new Response(null, { status: 204 })
      : problemResponse(problem('not_found', id));
  } catch { return problemResponse(problem('internal_error', id)); }
}
