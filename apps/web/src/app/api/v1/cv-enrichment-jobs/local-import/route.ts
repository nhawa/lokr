import { authorizeApiRequest } from '../../../../../lib/api-contract/authorization';
import { LocalImportError, importLocalOutput } from '../../../../../lib/cv-enrichment/local-import';
import { localImportOutputSchema } from '../../../../../lib/cv-enrichment/contract';
import { problem, problemResponse } from '../../../../../lib/api-contract/problem';
import { ResumeError } from '../../../../../lib/resumes/backend';
import { requestId, validationResponse } from '../../../../../lib/resumes/http';

export const runtime = 'nodejs';

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const body: unknown = await request.json();
    const parsed = localImportOutputSchema.safeParse(body);
    if (!parsed.success) return validationResponse(id, parsed.error);

    return Response.json(await importLocalOutput(owner, parsed.data), { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    if (error instanceof ResumeError || error instanceof LocalImportError) {
      return problemResponse(problem(error.code, id));
    }
    console.error('Unexpected local-import API error', { requestId: id, error });
    return problemResponse(problem('internal_error', id));
  }
}
