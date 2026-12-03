import { authorizeApiRequest } from '../../../../lib/api-contract/authorization';
import { problem, problemResponse } from '../../../../lib/api-contract/problem';
import { getApplicationRepository } from '../../../../lib/applications/backend';
import { requestId } from '../../../../lib/resumes/http';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  try {
    return Response.json(await getApplicationRepository().dashboard(owner.ownerId));
  } catch {
    return problemResponse(problem('internal_error', requestId()));
  }
}
