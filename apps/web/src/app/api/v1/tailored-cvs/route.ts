import { randomUUID } from 'node:crypto';
import { authorizeApiRequest } from '../../../../lib/api-contract/authorization';
import { opaqueIdSchema } from '../../../../lib/api-contract/common';
import { problem, problemResponse, validationProblem } from '../../../../lib/api-contract/problem';
import { requestId } from '../../../../lib/resumes/http';
import { draftJson, getTailoredDraftRepository } from '../../../../lib/tailoring/backend';
import { createTailoredDraftSchema } from '../../../../lib/tailoring/contract';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  const jobId = opaqueIdSchema.safeParse(new URL(request.url).searchParams.get('jobId'));
  if (!jobId.success) return problemResponse(validationProblem(id, [{ path: 'jobId', code: 'invalid_id', message: 'Provide a saved job identifier.' }]));
  try {
    return draftJson({ data: await getTailoredDraftRepository().list(owner.ownerId, jobId.data) });
  } catch {
    return problemResponse(problem('internal_error', id));
  }
}

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const parsed = createTailoredDraftSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(problem('validation_failed', id));
    const { jobId, resumeId, resumeVersionId, sourceRevision, model, blocks } = parsed.data;
    const draft = await getTailoredDraftRepository().create(owner.ownerId, randomUUID(), { jobId, resumeId, resumeVersionId, sourceRevision, model, blocks });
    if (draft === 'conflict') return problemResponse(problem('conflict', id, { detail: 'Reload the reviewed source CV before creating a draft.' }));
    if (draft === 'invalid_evidence') return problemResponse(validationProblem(id, [{ path: 'blocks', code: 'invalid_evidence', message: 'The draft includes a quote not found in the source CV.' }]));
    return draft ? draftJson(draft, 201) : problemResponse(problem('not_found', id));
  } catch (error) {
    return problemResponse(problem(error instanceof SyntaxError ? 'malformed_request' : 'internal_error', id));
  }
}
