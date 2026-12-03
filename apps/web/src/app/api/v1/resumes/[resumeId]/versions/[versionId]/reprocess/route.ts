import { authorizeApiRequest } from '../../../../../../../../lib/api-contract/authorization';
import { reprocessRequestSchema } from '../../../../../../../../lib/api-contract/resumes';
import { getResumeBackend } from '../../../../../../../../lib/resumes/backend';
import { requestId, resumeErrorResponse, validationResponse } from '../../../../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ resumeId: string; versionId: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const body: unknown = await request.json().catch(() => undefined);
    const parsed = reprocessRequestSchema.safeParse(body);
    if (!parsed.success) return validationResponse(id, parsed.error);
    const { resumeId, versionId } = await params;
    const version = await (await getResumeBackend()).reprocess(owner, resumeId, versionId, parsed.data.revision);
    return Response.json(version, { status: 202 });
  } catch (error) { return resumeErrorResponse(error, id); }
}
