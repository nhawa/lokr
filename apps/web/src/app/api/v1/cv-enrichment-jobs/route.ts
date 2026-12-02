import { authorizeApiRequest } from '../../../../lib/api-contract/authorization';
import { createCvEnrichmentJob, CvEnrichmentJobError } from '../../../../lib/cv-enrichment/backend';
import { createCvEnrichmentJobSchema } from '../../../../lib/cv-enrichment/contract';
import { problem, problemResponse } from '../../../../lib/api-contract/problem';
import { ResumeError } from '../../../../lib/resumes/backend';
import { requestId, validationResponse } from '../../../../lib/resumes/http';

export const runtime = 'nodejs';

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const body: unknown = await request.json();
    const parsed = createCvEnrichmentJobSchema.safeParse(body);
    if (!parsed.success) return validationResponse(id, parsed.error);

    const job = await createCvEnrichmentJob(owner, parsed.data);
    return Response.json(job, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    return errorResponse(error, id);
  }
}

function errorResponse(error: unknown, id: string): Response {
  if (error instanceof ResumeError) return problemResponse(problem(error.code, id));
  if (error instanceof CvEnrichmentJobError) return problemResponse(problem(error.code, id));
  console.error('Unexpected CV enrichment job API error', { requestId: id, error });
  return problemResponse(problem('internal_error', id));
}
