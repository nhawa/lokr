import { problem, problemResponse } from '../../../../../../lib/api-contract/problem';
import { draftJson, getTailoredDraftRepository, withTailoredDraft, type TailoredDraftContext } from '../../../../../../lib/tailoring/backend';
import { coverLetterSchema } from '../../../../../../lib/tailoring/contract';

export const runtime = 'nodejs';

export function GET(request: Request, context: TailoredDraftContext): Promise<Response> {
  return withTailoredDraft(request, context, async (ownerId, draftId, id) => {
    const letter = await getTailoredDraftRepository().getCoverLetter(ownerId, draftId);
    return letter ? draftJson(letter) : problemResponse(problem('not_found', id));
  });
}

export function PUT(request: Request, context: TailoredDraftContext): Promise<Response> {
  return withTailoredDraft(request, context, async (ownerId, draftId, id) => {
    const parsed = coverLetterSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(problem('validation_failed', id));
    const letter = await getTailoredDraftRepository().saveCoverLetter(ownerId, draftId, parsed.data.text);
    return letter ? draftJson(letter) : problemResponse(problem('not_found', id));
  });
}
