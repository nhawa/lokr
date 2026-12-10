import { z } from 'zod';

import { authorizeApiRequest } from '../../../../../lib/api-contract/authorization';
import { problem, problemResponse, validationProblem } from '../../../../../lib/api-contract/problem';
import { importJob, ImportError } from '../../../../../lib/jobs/import';
import { requestId } from '../../../../../lib/resumes/http';

export const runtime = 'nodejs';

const inputSchema = z.object({ url: z.string().trim().min(1).max(2048) }).strict();

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const parsed = inputSchema.safeParse(await request.json());
    if (!parsed.success) return problemResponse(validationProblem(id, parsed.error.issues.map((issue) => ({
      path: issue.path.join('.') || 'body', code: issue.code, message: issue.message,
    }))));
    return Response.json({ data: await importJob(parsed.data.url) });
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    if (error instanceof ImportError) {
      if (error.reason === 'invalid_url') return problemResponse(problem('validation_failed', id, { detail: 'Enter a public HTTP or HTTPS URL without credentials.' }));
      if (error.reason === 'unsupported') return problemResponse(problem('unsupported_media_type', id, { detail: 'The job page must be an uncompressed HTML document.' }));
      if (error.reason === 'too_large') return problemResponse(problem('upload_too_large', id, { detail: 'The job page exceeds the permitted size.' }));
      return problemResponse(problem('extraction_unavailable', id, { detail: 'The job page could not be retrieved. Enter its details manually.' }));
    }
    return problemResponse(problem('internal_error', id));
  }
}
