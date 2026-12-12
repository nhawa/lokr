import { authorizeApiRequest } from '../../../../../../../lib/api-contract/authorization';
import { opaqueIdSchema } from '../../../../../../../lib/api-contract/common';
import { problem, problemResponse } from '../../../../../../../lib/api-contract/problem';
import { getApplicationRepository } from '../../../../../../../lib/applications/backend';
import { requestId } from '../../../../../../../lib/resumes/http';
import { renderCvPdf } from '../../../../../../../lib/resumes/pdf';

export const runtime = 'nodejs';

export async function GET(request: Request, { params }: { params: Promise<{ applicationId: string }> }): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { applicationId } = await params;
    if (!opaqueIdSchema.safeParse(applicationId).success) return problemResponse(problem('not_found', id));
    const snapshot = await getApplicationRepository().getTailoredSnapshot(owner.ownerId, applicationId);
    if (!snapshot) return problemResponse(problem('not_found', id));
    if (!snapshot.reviewedAt) return problemResponse(problem('conflict', id, { detail: 'This attached CV was not reviewed when it was saved.' }));
    return await renderCvPdf(snapshot.text, 'tailored-cv', id);
  } catch {
    return problemResponse(problem('internal_error', id));
  }
}
