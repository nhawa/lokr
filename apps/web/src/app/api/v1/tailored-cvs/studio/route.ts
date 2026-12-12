import { authorizeApiRequest } from '../../../../../lib/api-contract/authorization';
import { problem, problemResponse } from '../../../../../lib/api-contract/problem';
import { requestId } from '../../../../../lib/resumes/http';
import { draftJson, getTailoredDraftRepository } from '../../../../../lib/tailoring/backend';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    return draftJson({ data: await getTailoredDraftRepository().listStudioJobs(owner.ownerId) });
  } catch {
    return problemResponse(problem('internal_error', id));
  }
}
