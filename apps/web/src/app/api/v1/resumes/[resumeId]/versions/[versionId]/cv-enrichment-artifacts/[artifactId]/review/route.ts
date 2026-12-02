import { authorizeApiRequest } from '../../../../../../../../../../lib/api-contract/authorization';
import { CvEnrichmentArtifactError, reviewCvEnrichmentArtifact } from '../../../../../../../../../../lib/cv-enrichment/artifacts';
import { reviewCvEnrichmentArtifactSchema } from '../../../../../../../../../../lib/cv-enrichment/contract';
import { problem, problemResponse } from '../../../../../../../../../../lib/api-contract/problem';
import { requestId, validationResponse } from '../../../../../../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ artifactId: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const body: unknown = await request.json();
    const parsed = reviewCvEnrichmentArtifactSchema.safeParse(body);
    if (!parsed.success) return validationResponse(id, parsed.error);

    const { artifactId } = await params;
    return Response.json(await reviewCvEnrichmentArtifact(owner, artifactId, parsed.data.action));
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    if (error instanceof CvEnrichmentArtifactError) return problemResponse(problem(error.code, id));
    console.error('Unexpected CV enrichment artifact review API error', { requestId: id, error });
    return problemResponse(problem('internal_error', id));
  }
}
