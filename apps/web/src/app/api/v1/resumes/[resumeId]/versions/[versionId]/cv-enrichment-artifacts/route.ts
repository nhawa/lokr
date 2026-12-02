import { authorizeApiRequest } from '../../../../../../../../lib/api-contract/authorization';
import { listCvEnrichmentArtifacts } from '../../../../../../../../lib/cv-enrichment/artifacts';
import { problem, problemResponse } from '../../../../../../../../lib/api-contract/problem';
import { requestId } from '../../../../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ resumeId: string; versionId: string }> };

export async function GET(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { resumeId, versionId } = await params;
    return Response.json(await listCvEnrichmentArtifacts(owner, resumeId, versionId));
  } catch (error) {
    console.error('Unexpected CV enrichment artifact list API error', { requestId: id, error });
    return problemResponse(problem('internal_error', id));
  }
}
