import { authorizeApiRequest } from '../../../../../lib/api-contract/authorization';
import { LocalImportManifestError, issueLocalImportManifest } from '../../../../../lib/cv-enrichment/manifest';
import { createLocalImportManifestSchema } from '../../../../../lib/cv-enrichment/contract';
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
    const parsed = createLocalImportManifestSchema.safeParse(body);
    if (!parsed.success) return validationResponse(id, parsed.error);

    const manifest = await issueLocalImportManifest(owner, parsed.data);
    return Response.json(manifest, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    if (error instanceof ResumeError) return problemResponse(problem(error.code, id));
    if (error instanceof LocalImportManifestError) return problemResponse(problem(error.code, id));
    console.error('Unexpected local-import manifest API error', { requestId: id, error });
    return problemResponse(problem('internal_error', id));
  }
}
