import { randomUUID } from 'node:crypto';

import { extensionJobSchema } from '../../../../../lib/extension/contract';
import { getExtensionJobRepository } from '../../../../../lib/extension/backend';
import { authorizeExtensionRequest, extensionCorsHeaders, PayloadTooLargeError, preflight, readBoundedJson, withExtensionCors } from '../../../../../lib/extension/http';
import { requestId } from '../../../../../lib/resumes/http';

export const runtime = 'nodejs';

export function OPTIONS(request: Request): Response { return preflight(request); }

function duplicateResponse(request: Request, jobId: string): Response {
  return Response.json({
    type: 'https://lokr.local/problems/conflict',
    title: 'Job already imported',
    status: 409,
    code: 'conflict',
    detail: 'A job from this source URL already exists.',
    requestId: requestId(),
    existing_job_id: jobId,
    existing_job_url: `/#/jobs/${encodeURIComponent(jobId)}`,
  }, { status: 409, headers: { ...Object.fromEntries(extensionCorsHeaders(request)), 'Content-Type': 'application/problem+json' } });
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false;
  return error.code === '23505';
}

export async function POST(request: Request): Promise<Response> {
  const owner = await authorizeExtensionRequest(request);
  if (owner instanceof Response) return withExtensionCors(request, owner);
  try {
    const raw = await readBoundedJson(request);
    const parsed = extensionJobSchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json({ detail: 'One or more job fields are invalid.', issues: parsed.error.issues }, {
        status: 400, headers: extensionCorsHeaders(request),
      });
    }
    const input = parsed.data;
    const repository = getExtensionJobRepository();
    const existing = await repository.findBySourceUrl(owner.ownerId, input.source_url);
    if (existing) return duplicateResponse(request, existing.id);
    try {
      const job = await repository.createFromExtension(owner.ownerId, randomUUID(), {
        title: input.title,
        company: input.company ?? '',
        description: input.description ?? '',
        sourceUrl: input.source_url,
        sourcePlatform: input.source_platform,
        location: input.location,
        employmentType: input.employment_type,
        workplaceType: input.workplace_type,
        salaryText: input.salary,
        experienceLevel: input.experience_level,
        postedAt: input.posted_at ? new Date(input.posted_at) : null,
        companyWebsite: input.company_website,
        responsibilities: input.responsibilities,
        requirements: input.requirements,
        qualifications: input.qualifications,
        benefits: input.benefits,
      });
      return Response.json({ data: { job_id: job.id, status: 'created', job } }, { status: 201, headers: extensionCorsHeaders(request) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const raced = await repository.findBySourceUrl(owner.ownerId, input.source_url);
        if (raced) return duplicateResponse(request, raced.id);
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof SyntaxError) return Response.json({ detail: 'The request could not be read.' }, { status: 400, headers: extensionCorsHeaders(request) });
    if (error instanceof PayloadTooLargeError) return Response.json({ detail: 'The request payload is too large.' }, { status: 413, headers: extensionCorsHeaders(request) });
    return Response.json({ detail: 'The job could not be saved.' }, { status: 500, headers: extensionCorsHeaders(request) });
  }
}
