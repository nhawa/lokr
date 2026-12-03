import { problem, problemResponse } from '../../../../../../lib/api-contract/problem';
import { revisionTokenSchema } from '../../../../../../lib/api-contract/resumes';
import { renderCvPdf } from '../../../../../../lib/resumes/pdf';
import { getTailoredDraftRepository, withTailoredDraft, type TailoredDraftContext } from '../../../../../../lib/tailoring/backend';

export const runtime = 'nodejs';

export function GET(request: Request, context: TailoredDraftContext): Promise<Response> {
  return withTailoredDraft(request, context, async (ownerId, draftId, id) => {
    const revision = revisionTokenSchema.safeParse(new URL(request.url).searchParams.get('revision'));
    if (!revision.success) return problemResponse(problem('export_request_invalid', id));
    const result = await getTailoredDraftRepository().exportContent(ownerId, draftId, revision.data);
    if (!result) return problemResponse(problem('not_found', id));
    if (result === 'conflict') return problemResponse(problem('conflict', id, { detail: 'Export requires the current saved and reviewed draft revision.' }));
    return renderCvPdf(result.text, 'tailored-cv', id);
  });
}
