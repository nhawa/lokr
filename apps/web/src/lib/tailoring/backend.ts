import 'server-only';
import { getDatabase, TailoredDraftRepository, type TailoredDraft } from '@lokr/database';
import { authorizeApiRequest } from '../api-contract/authorization';
import { opaqueIdSchema } from '../api-contract/common';
import { problem, problemResponse } from '../api-contract/problem';
import { requestId } from '../resumes/http';

export function getTailoredDraftRepository(): TailoredDraftRepository {
  return new TailoredDraftRepository(getDatabase());
}

export function draftJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function draftResponse(draft: TailoredDraft | 'conflict' | null, requestIdentifier: string): Response {
  if (draft === 'conflict') return problemResponse(problem('conflict', requestIdentifier, { detail: 'The saved draft revision has changed.' }));
  return draft ? draftJson(draft) : problemResponse(problem('not_found', requestIdentifier));
}

export type TailoredDraftContext = { params: Promise<{ draftId: string }> };

export async function withTailoredDraft(
  request: Request,
  context: TailoredDraftContext,
  handle: (ownerId: string, draftId: string, requestIdentifier: string) => Promise<Response>,
): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { draftId } = await context.params;
    if (!opaqueIdSchema.safeParse(draftId).success) return problemResponse(problem('not_found', id));
    return await handle(owner.ownerId, draftId, id);
  } catch (error) {
    return problemResponse(problem(error instanceof SyntaxError ? 'malformed_request' : 'internal_error', id));
  }
}
