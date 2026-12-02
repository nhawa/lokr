import { authorizeApiRequest } from '../../../../../../../../lib/api-contract/authorization';
import { chromium } from '@playwright/test';
import { z } from 'zod';

import { revisionTokenSchema } from '../../../../../../../../lib/api-contract/resumes';
import { problem, problemResponse } from '../../../../../../../../lib/api-contract/problem';
import { renderResumeTemplate, toResumeTemplateData } from '../../../../../../../../lib/resume-template';
import { getResumeBackend, ResumeError } from '../../../../../../../../lib/resumes/backend';
import { requestId, resumeErrorResponse, validationResponse } from '../../../../../../../../lib/resumes/http';

export const runtime = 'nodejs';
type Context = { params: Promise<{ resumeId: string; versionId: string }> };
const schema = z.object({ revision: revisionTokenSchema }).strict();

function safeFilename(value: string): string {
  const name = value.replace(/\.pdf$/i, '').replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '');
  return `${name || 'resume'}.pdf`;
}

export async function POST(request: Request, { params }: Context): Promise<Response> {
  const owner = await authorizeApiRequest(request);
  if (owner instanceof Response) return owner;
  const id = requestId();
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    const body: unknown = await request.json().catch(() => undefined);
    const parsed = schema.safeParse(body);
    if (!parsed.success) return validationResponse(id, parsed.error);
    const { resumeId, versionId } = await params;
    const document = await (await getResumeBackend()).exportContent(owner, resumeId, versionId, parsed.data.revision);
    browser = await chromium.launch({ headless: true }).catch(() => chromium.launch({ channel: 'chrome', headless: true }));
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><title>Resume</title></head><body>${renderResumeTemplate(toResumeTemplateData(document.text))}</body></html>`, { waitUntil: 'load' });
    const pdf = await page.pdf({ format: 'Letter', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false });
    return new Response(Uint8Array.from(pdf), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${safeFilename(document.filename)}"`, 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof SyntaxError) return problemResponse(problem('malformed_request', id));
    // Renderer failures are deliberately not distinguishable from browser/process errors.
    if (!(error instanceof ResumeError)) return problemResponse(problem('export_unavailable', id));
    return resumeErrorResponse(error, id);
  } finally { await browser?.close().catch(() => undefined); }
}
