import { updateContentRequestSchema } from '../../../../../../../../lib/api-contract/resumes';
import { ownerFromRequest, resumeBackend } from '../../../../../../../../lib/resumes/backend';
import { requestId, resumeErrorResponse, validationResponse } from '../../../../../../../../lib/resumes/http';
import { problem, problemResponse } from '../../../../../../../../lib/api-contract/problem';

export const runtime = 'nodejs';
type Context = { params: Promise<{ resumeId: string; versionId: string }> };

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  const id = requestId();
  try {
    const body: unknown = await request.json().catch(() => undefined);
    const parsed = updateContentRequestSchema.safeParse(body);
    if (!parsed.success) return validationResponse(id, parsed.error);
    const { resumeId, versionId } = await params;
    return Response.json(resumeBackend.updateContent(ownerFromRequest(request), resumeId, versionId, parsed.data.text, parsed.data.source, parsed.data.revision));
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    return resumeErrorResponse(error, id);
  }
}
