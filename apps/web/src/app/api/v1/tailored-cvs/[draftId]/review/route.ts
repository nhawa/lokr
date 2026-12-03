import { problem, problemResponse } from '../../../../../../lib/api-contract/problem';
import { draftResponse, getTailoredDraftRepository, withTailoredDraft, type TailoredDraftContext } from '../../../../../../lib/tailoring/backend';
import { reviewTailoredDraftSchema } from '../../../../../../lib/tailoring/contract';

export const runtime = 'nodejs';

export function POST(request: Request, context: TailoredDraftContext): Promise<Response> {
  return withTailoredDraft(request, context, async (ownerId, draftId, id) => {
    const parsed = reviewTailoredDraftSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(problem('validation_failed', id));
    return draftResponse(await getTailoredDraftRepository().review(ownerId, draftId, parsed.data.revision), id);
  });
}
