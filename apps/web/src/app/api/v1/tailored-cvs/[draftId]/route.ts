import { problem, problemResponse } from '../../../../../lib/api-contract/problem';
import { draftResponse, getTailoredDraftRepository, withTailoredDraft, type TailoredDraftContext } from '../../../../../lib/tailoring/backend';
import { patchTailoredDraftSchema } from '../../../../../lib/tailoring/contract';

export const runtime = 'nodejs';

export function GET(request: Request, context: TailoredDraftContext): Promise<Response> {
  return withTailoredDraft(request, context, async (ownerId, draftId, id) => draftResponse(await getTailoredDraftRepository().get(ownerId, draftId), id));
}

export function PATCH(request: Request, context: TailoredDraftContext): Promise<Response> {
  return withTailoredDraft(request, context, async (ownerId, draftId, id) => {
    const parsed = patchTailoredDraftSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(problem('validation_failed', id));
    return draftResponse(await getTailoredDraftRepository().update(ownerId, draftId, parsed.data.revision, parsed.data.blocks), id);
  });
}

export function DELETE(request: Request, context: TailoredDraftContext): Promise<Response> {
  return withTailoredDraft(request, context, async (ownerId, draftId, id) => (
    await getTailoredDraftRepository().delete(ownerId, draftId) ? new Response(null, { status: 204 }) : problemResponse(problem('not_found', id))
  ));
}
