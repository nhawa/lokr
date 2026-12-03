import { authorizeApiRequest } from '../../../../../../../../lib/api-contract/authorization';
import { getResumeBackend } from '../../../../../../../../lib/resumes/backend';
import { requestId, resumeErrorResponse } from '../../../../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ resumeId: string; versionId: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { resumeId, versionId } = await params;
    const version = await (await getResumeBackend()).retryExtraction(owner, resumeId, versionId);
    return Response.json(version);
  } catch (error) { return resumeErrorResponse(error, id); }
}
