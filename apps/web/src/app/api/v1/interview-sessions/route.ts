import { randomUUID } from 'node:crypto';
import { authorizeApiRequest } from '../../../../lib/api-contract/authorization';
import { problem, problemResponse, validationProblem } from '../../../../lib/api-contract/problem';
import { getInterviewSessionRepository } from '../../../../lib/interview/backend';
import { createInterviewRunSchema, createInterviewSessionSchema } from '../../../../lib/interview/contract';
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
    const body: unknown = await request.json();
    const isRun = !!body && typeof body === 'object' && 'questionCount' in body;
    const repository = getInterviewSessionRepository();
    const session = isRun
      ? await (async () => {
        const parsed = createInterviewRunSchema.safeParse(body);
        if (!parsed.success) return problemResponse(validationProblem(id, parsed.error.issues.slice(0, 100).map(issue => ({ path: issue.path.join('.') || 'body', code: issue.code, message: issue.message }))));
        const { applicationId, model, questionCount, language, cvSource, result } = parsed.data;
        return repository.createRun(owner.ownerId, randomUUID(), { applicationId, model, questionCount, language, cvSource, result });
      })()
      : await (async () => {
        const parsed = createInterviewSessionSchema.safeParse(body);
        if (!parsed.success) return problemResponse(validationProblem(id, parsed.error.issues.slice(0, 100).map(issue => ({ path: issue.path.join('.') || 'body', code: issue.code, message: issue.message }))));
        const { applicationId, model, result } = parsed.data;
        return repository.create(owner.ownerId, randomUUID(), { applicationId, model, result });
      })();
    if (session instanceof Response) return session;
    if (session === 'invalid_evidence') return problemResponse(validationProblem(id, [{ path: 'result', code: 'invalid_evidence', message: 'The questions contain invalid evidence.' }]));
    return session ? Response.json(session, { status: 201 }) : problemResponse(problem('not_found', id));
  } catch (error) { return problemResponse(problem(error instanceof SyntaxError ? 'malformed_request' : 'internal_error', id)); }
}
