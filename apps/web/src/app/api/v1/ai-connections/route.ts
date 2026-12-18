import { authorizeApiRequest } from '../../../../lib/api-contract/authorization';
import { getAIConnectionRepository, toAIConnectionResponse } from '../../../../lib/ai-connections/backend';
import { problem, problemResponse } from '../../../../lib/api-contract/problem';
import { ResumeError } from '../../../../lib/resumes/backend';
import { requestId } from '../../../../lib/resumes/http';

export const runtime = 'nodejs';

export async function GET(request: Request): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const connections = await getAIConnectionRepository().listSnapshots(owner.ownerId);
    return Response.json({ data: connections.map(toAIConnectionResponse) });
  } catch (error) {
    return handleError(error, id);
  }
}

function handleError(error: unknown, id: string): Response {
  if (error instanceof ResumeError) return problemResponse(problem('not_found', id));
  console.error('Unexpected AI connection API error', { requestId: id, error });
  return problemResponse(problem('internal_error', id));
}
