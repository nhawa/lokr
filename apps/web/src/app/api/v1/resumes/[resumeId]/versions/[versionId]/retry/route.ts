import { getResumeBackend, ownerFromRequest, triggerResumeExtraction } from '../../../../../../../../lib/resumes/backend';
import { requestId, resumeErrorResponse } from '../../../../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ resumeId: string; versionId: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  const id = requestId();
  try {
    const { resumeId, versionId } = await params;
    const version = await (await getResumeBackend()).retryExtraction(ownerFromRequest(request), resumeId, versionId);
    void triggerResumeExtraction();
    return Response.json(version);
  } catch (error) { return resumeErrorResponse(error, id); }
}
