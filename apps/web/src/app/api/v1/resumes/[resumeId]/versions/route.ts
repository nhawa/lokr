import { authorizeApiRequest } from '../../../../../../lib/api-contract/authorization';
import { uploadVersionMetadataSchema } from '../../../../../../lib/api-contract/resumes';
import { getResumeBackend, triggerResumeExtraction } from '../../../../../../lib/resumes/backend';
import { requestId, resumeErrorResponse, validationResponse } from '../../../../../../lib/resumes/http';
import { problem, problemResponse } from '../../../../../../lib/api-contract/problem';

export const runtime = 'nodejs';

type Context = { params: Promise<{ resumeId: string }> };

export async function GET(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const { resumeId } = await params;
    const versions = await (await getResumeBackend()).listVersions(owner, resumeId);
    return Response.json({ data: versions });
  } catch (error) { return resumeErrorResponse(error, id); }
}

export async function POST(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return problemResponse(problem('malformed_request', id));
    const candidate = {
      filename: form.get('filename') ?? file.name,
      mimeType: form.get('mimeType') ?? file.type,
      byteSize: Number(form.get('byteSize') ?? file.size),
      ...(typeof form.get('idempotencyKey') === 'string' ? { idempotencyKey: form.get('idempotencyKey') } : {}),
    };
    const parsed = uploadVersionMetadataSchema.safeParse(candidate);
    if (!parsed.success) return validationResponse(id, parsed.error);
    const { resumeId } = await params;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const version = await (await getResumeBackend()).upload(owner, resumeId, parsed.data, bytes);
    void triggerResumeExtraction();
    return Response.json(version, { status: 201 });
  } catch (error) { return resumeErrorResponse(error, id); }
}
