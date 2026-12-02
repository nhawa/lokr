import { authorizeApiRequest } from '../../../../../../lib/api-contract/authorization';
import { cancelCvEnrichmentJob, CvEnrichmentJobError } from '../../../../../../lib/cv-enrichment/backend';
import { opaqueIdSchema } from '../../../../../../lib/api-contract/common';
import { problem, problemResponse } from '../../../../../../lib/api-contract/problem';
import { ResumeError } from '../../../../../../lib/resumes/backend';
import { requestId } from '../../../../../../lib/resumes/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ jobId: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { jobId } = await params;
    if (!opaqueIdSchema.safeParse(jobId).success) return problemResponse(problem('not_found', id));
    return Response.json(await cancelCvEnrichmentJob(owner, jobId));
  } catch (error) {
    if (error instanceof ResumeError) return problemResponse(problem(error.code, id));
    if (error instanceof CvEnrichmentJobError) return problemResponse(problem(error.code, id));
    console.error('Unexpected CV enrichment cancellation API error', { requestId: id, error });
    return problemResponse(problem('internal_error', id));
  }
}
