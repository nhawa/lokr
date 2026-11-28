import { getResumeBackend, ownerFromRequest } from '../../../../../../../lib/resumes/backend';
import { requestId, resumeErrorResponse } from '../../../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ resumeId: string; versionId: string }> };

export async function GET(request: Request, { params }: Context): Promise<Response> {
  const id = requestId();
  try {
    const { resumeId, versionId } = await params;
    return Response.json(await (await getResumeBackend()).detailFor(ownerFromRequest(request), resumeId, versionId));
  } catch (error) { return resumeErrorResponse(error, id); }
}
