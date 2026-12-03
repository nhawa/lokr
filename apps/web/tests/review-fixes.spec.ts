import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
});

test('edited CV requires saving and a new review', async ({ page }) => {
  await page.goto('/#/cv/CV01');
  await page.getByLabel('CV source (Markdown)').fill('# Candidate\n\n## Summary\nUpdated text');
  await expect(page.locator('#cv-preview')).toContainText('Needs review');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#cv-preview')).toContainText('Needs review');
  await page.getByRole('button', { name: 'Mark as reviewed' }).click();
  await expect(page.locator('#cv-preview')).toContainText('Reviewed');
  await page.getByLabel('CV source (Markdown)').fill('# Candidate\n\n## Summary\nAnother edit');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByLabel('CV source (Markdown)').fill('# Candidate\n\n## Summary\nUnsaved edit');
  await expect(page.getByRole('button', { name: 'Mark as reviewed' })).toBeDisabled();
});

test('interview preparation uses a real application, consented provider data and persistent practice answers', async ({ page }) => {
  const jobDescription = 'Build reliable TypeScript services.';
  const cvText = 'Built TypeScript services for customers.';
  const question = { question: 'Describe your TypeScript work.', rationale: 'The role needs TypeScript.', talkingPoints: ['Explain a service you built.'], answerStructure: 'Context, action, result.', jobEvidence: 'TypeScript services', cvEvidence: 'Built TypeScript services' };
  const result = { questions: [question] };
  const application = { id: 'application_test_1', jobId: 'job_test_1', resumeVersionId: versionId, status: 'interview', job: { title: 'Engineer', company: 'Example' }, resume: { label: 'Synthetic CV', version: 1 } };
  const readyVersion = { ...version(versionId, resumeId, cvText), reviewStatus: 'reviewed', content: { ...version(versionId, resumeId, cvText).content!, reviewedAt: timestamp } };
  const session = { id: 'interview_test_1', applicationId: application.id, model: 'synthetic-model', result, answers: [''], createdAt: timestamp };
  let savedPayload: unknown;
  let savedAnswersPayload: unknown;
  await page.addInitScript(() => localStorage.setItem('lokr.ai.openai.api-key', 'synthetic-key'));
  await page.route('**/api/v1/applications', route => route.fulfill({ json: { data: [application] } }));
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [{ id: 'job_test_1', title: 'Engineer', company: 'Example', description: jobDescription }] } }));
  await page.route('**/api/v1/ai-connections', route => route.fulfill({ json: { data: [{ id: 'connection_1', kind: 'api', provider: 'openai', model: 'synthetic-model', isDefault: true, lastTestedAt: null, lastTestStatus: null }] } }));
  await page.route('**/api/v1/interview-sessions', async route => {
    if (route.request().method() === 'POST') {
      savedPayload = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: session });
    }
    return route.fulfill({ json: { data: [] } });
  });
  await page.route('**/api/v1/interview-sessions/interview_test_1', async route => {
    if (route.request().method() === 'PATCH') savedAnswersPayload = route.request().postDataJSON();
    return route.fulfill({ json: { ...session, answers: ['I built a TypeScript service.'] } });
  });
  await page.route('**/api/v1/resumes**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith(`/versions/${versionId}`)) return route.fulfill({ json: readyVersion });
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: [readyVersion] } });
    return route.fulfill({ json: { data: [summary(resumeId, versionId, 'Synthetic CV')], page: { nextCursor: null } } });
  });
  await page.route('https://api.openai.com/v1/chat/completions', route => route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(result) } }] } }));
  await page.goto('/#/interviews');
  await expect(page.getByRole('heading', { name: 'Interview preparation' })).toBeVisible();
  await page.locator('select').selectOption(application.id);
  await page.getByRole('checkbox', { name: /I consent to sending/ }).check();
  const createResponse = page.waitForResponse(response => response.url().includes('/api/v1/interview-sessions') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Generate questions' }).click();
  await expect(page.getByRole('heading', { name: question.question })).toBeVisible();
  await expect(page.getByText('The role needs TypeScript.')).toBeVisible();
  const response = await createResponse;
  expect(response.status()).toBe(201);
  expect(await response.json()).toMatchObject(session);
  expect(savedPayload).toMatchObject({ applicationId: application.id, consent: true, result });
  expect(JSON.stringify(savedPayload)).not.toContain(jobDescription);
  expect(JSON.stringify(savedPayload)).not.toContain(cvText);
  expect(JSON.stringify(savedPayload)).not.toContain('synthetic-key');
  await page.getByLabel('Your practice answer').fill('I built a TypeScript service.');
  await page.getByRole('button', { name: 'Save practice answers' }).click();
  await expect(page.getByText('Practice answers saved.')).toBeVisible();
  expect(savedAnswersPayload).toEqual({ answers: ['I built a TypeScript service.'] });
  await page.screenshot({ path: 'test-results/interview-preparation.png', fullPage: true });
});

test('a dropped file can be validated and added to the session', async ({ page }) => {
  await page.route('**/api/v1/resumes**', async route => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/resumes' && method === 'GET') return route.fulfill({ json: { data: [], page: {} } });
    if (path === '/api/v1/resumes' && method === 'POST') return route.fulfill({ json: summary(resumeId, versionId, 'sample.pdf') });
    if (path.endsWith('/versions') && method === 'POST') return route.fulfill({ json: version(versionId, resumeId) });
    return route.fulfill({ json: version(versionId, resumeId, extractedText) });
  });
  await page.goto('/#/cv/upload');
  const files = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['%PDF-1.7\n'], 'sample.pdf', { type: 'application/pdf' }));
    return transfer;
  });
  await page.locator('.upload-dropzone').dispatchEvent('drop', { dataTransfer: files });
  await expect(page.getByText('sample.pdf', { exact: true })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Upload CV' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'CV editor' })).toBeVisible();
});

const timestamp = '2026-01-01T00:00:00.000Z';
const resumeId = 'resume_test_1';
const versionId = 'version_test_1';
const extractedText = '# Extracted candidate\n\nUnique extracted experience';
const refreshedText = '# Refreshed candidate\n\nNew server text';
const secondText = '# Second candidate\n\nSecond version text';
const summary = (id: string, version: string, label: string) => ({
  id, label, createdAt: timestamp, updatedAt: timestamp,
  latestVersion: { id: version, version: 1, extractionStatus: 'ready', reviewStatus: 'needs_review', createdAt: timestamp },
});
const version = (id: string, resume: string, text?: string) => ({
  id, resumeId: resume, version: 1,
  document: { filename: 'sample.pdf', mimeType: 'application/pdf', byteSize: 9, checksum: `sha256:${'a'.repeat(64)}`, uploadedAt: timestamp },
  extractionStatus: text ? 'ready' : 'queued', reviewStatus: text ? 'needs_review' : 'not_ready',
  extractionFailureCategory: null,
  content: text ? { parsedText: text, editedText: null, source: 'parsed', revision: 'revision_1', reviewedAt: null } : null,
  createdAt: timestamp, updatedAt: timestamp,
});

test('displays the active source instead of a retained inactive edit', async ({ page }) => {
  let source: 'parsed' | 'owner_edit' = 'parsed';
  let reviewed = false;
  const detail = () => ({
    ...version(versionId, resumeId, extractedText),
    reviewStatus: reviewed ? 'reviewed' : 'needs_review',
    content: { parsedText: extractedText, editedText: secondText, source, revision: 'revision_1', reviewedAt: reviewed ? timestamp : null },
  });
  await page.route('**/api/v1/resumes**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/resumes') return route.fulfill({ json: { data: [summary(resumeId, versionId, 'sample.pdf')], page: {} } });
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: [detail()] } });
    if (path.endsWith('/review')) reviewed = true;
    return route.fulfill({ json: detail() });
  });
  await page.goto(`/#/cv/${versionId}`);
  const editor = page.getByLabel('CV source (Markdown)');
  await expect(editor).toHaveValue(extractedText);
  await page.getByRole('button', { name: 'Mark as reviewed' }).click();
  await expect(page.locator('#cv-preview')).toContainText('Reviewed');
  await expect(editor).toHaveValue(extractedText);
  source = 'owner_edit';
  await page.reload();
  await expect(editor).toHaveValue(secondText);
  source = 'parsed';
  await page.reload();
  await expect(editor).toHaveValue(extractedText);
});

test('reprocessing previews a separate candidate and protects unsaved changes', async ({ page }) => {
  const candidateId = 'version_candidate_1';
  const candidateText = '# Reprocessed\n\n- **New** extraction';
  let sourceRevision = 'revision_1';
  let posts = 0;
  let writes = 0;
  await page.route('**/api/v1/resumes**', async route => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/resumes') return route.fulfill({ json: { data: [summary(resumeId, versionId, 'sample.pdf')], page: {} } });
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: [version(versionId, resumeId, extractedText)] } });
    if (path.endsWith('/reprocess')) {
      posts += 1;
      expect(route.request().postDataJSON()).toEqual({ revision: 'revision_1' });
      return route.fulfill({ status: 202, json: version(candidateId, resumeId) });
    }
    if (method !== 'GET') { writes += 1; return route.fulfill({ status: 500 }); }
    if (path.endsWith(candidateId)) return route.fulfill({ json: version(candidateId, resumeId, candidateText) });
    const source = version(versionId, resumeId, extractedText);
    return route.fulfill({ json: { ...source, content: { ...source.content!, revision: sourceRevision } } });
  });
  await page.goto(`/#/cv/${versionId}`);
  const editor = page.getByLabel('CV source (Markdown)');
  await expect(editor).toHaveValue(extractedText);
  await editor.fill('My unsaved draft');
  await page.getByRole('button', { name: 'Reprocess original file' }).click();
  const candidate = page.getByRole('article', { name: 'Reprocessing candidate preview' });
  await expect(candidate.getByRole('heading', { name: 'Reprocessed' })).toBeVisible();
  await expect(editor).toHaveValue('My unsaved draft');
  await editor.fill('Newer draft');
  await expect(page.getByRole('button', { name: 'Apply to editor' })).toBeDisabled();
  await page.getByRole('button', { name: 'Reject candidate' }).click();
  await expect(editor).toHaveValue('Newer draft');
  await page.getByRole('button', { name: 'Reprocess original file' }).click();
  await expect(candidate).toBeVisible();
  sourceRevision = 'revision_2';
  await page.getByRole('button', { name: 'Apply to editor' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'saved version changed' })).toBeVisible();
  await expect(editor).toHaveValue('Newer draft');
  sourceRevision = 'revision_1';
  await page.getByRole('button', { name: 'Apply to editor' }).click();
  await expect(editor).toHaveValue(candidateText);
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  expect(posts).toBe(2);
  expect(writes).toBe(0);
});

test('cancelled or failed reprocessing never changes the editor', async ({ page }) => {
  const pending = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  let requests = 0;
  await page.route('**/api/v1/resumes**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/resumes') return route.fulfill({ json: { data: [summary(resumeId, versionId, 'sample.pdf')], page: {} } });
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: [version(versionId, resumeId, extractedText)] } });
    if (path.endsWith('/reprocess')) {
      requests += 1;
      if (requests === 1) { started.resolve(); await pending.promise; return route.fulfill({ status: 202, json: version('version_cancelled', resumeId) }); }
      return route.fulfill({ status: 409 });
    }
    return route.fulfill({ json: version(versionId, resumeId, extractedText) });
  });
  await page.goto(`/#/cv/${versionId}`);
  const editor = page.getByLabel('CV source (Markdown)');
  await expect(editor).toHaveValue(extractedText);
  await editor.fill('Keep this draft');
  await page.getByRole('button', { name: 'Reprocess original file' }).click();
  await started.promise;
  await page.locator('#cv-reprocess').getByRole('button', { name: 'Cancel' }).click();
  pending.resolve();
  await page.getByRole('button', { name: 'Reprocess original file' }).click();
  await expect(page.locator('#cv-reprocess').getByRole('alert')).toContainText('Could not start reprocessing');
  await expect(editor).toHaveValue('Keep this draft');
  await expect(page.getByRole('article', { name: 'Reprocessing candidate preview' })).toHaveCount(0);
});

test('queued upload displays extracted text in the editor and preview', async ({ page }) => {
  const extraction = Promise.withResolvers<void>();
  await page.route('**/api/v1/resumes**', async route => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/resumes' && method === 'GET') return route.fulfill({ json: { data: [], page: {} } });
    if (path === '/api/v1/resumes' && method === 'POST') return route.fulfill({ json: summary(resumeId, versionId, 'sample.pdf') });
    if (path.endsWith('/versions') && method === 'POST') return route.fulfill({ json: version(versionId, resumeId) });
    await extraction.promise;
    return route.fulfill({ json: version(versionId, resumeId, extractedText) });
  });
  await page.goto('/#/cv/upload');
  await page.locator('input[type=file]').setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n') });
  await page.getByRole('dialog').getByRole('button', { name: 'Upload CV' }).click();
  const editor = page.getByLabel('CV source (Markdown)');
  await expect(editor).toBeDisabled();
  extraction.resolve();
  await expect(editor).toHaveValue(extractedText);
  await expect(page.locator('#cv-preview')).toContainText('Unique extracted experience');
});

test('server refresh preserves an edited draft and switching versions resets the editor', async ({ page }) => {
  const list = Promise.withResolvers<void>();
  const secondResume = 'resume_test_2';
  const secondVersion = 'version_test_2';
  let initialListFinished = false;
  await page.route('**/api/v1/resumes**', async route => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/resumes' && method === 'GET') {
      await list.promise;
      initialListFinished = true;
      return route.fulfill({ json: { data: [summary(resumeId, versionId, 'refreshed.pdf'), summary(secondResume, secondVersion, 'second.pdf')], page: {} } });
    }
    if (path === '/api/v1/resumes' && method === 'POST') return route.fulfill({ json: summary(resumeId, versionId, 'sample.pdf') });
    if (path.endsWith('/versions') && method === 'POST') return route.fulfill({ json: version(versionId, resumeId) });
    if (path.endsWith('/versions') && method === 'GET') {
      const second = path.includes(secondResume);
      return route.fulfill({ json: { data: [second ? version(secondVersion, secondResume, secondText) : version(versionId, resumeId, refreshedText)] } });
    }
    if (path.includes(secondVersion)) return route.fulfill({ json: version(secondVersion, secondResume, secondText) });
    return route.fulfill({ json: version(versionId, resumeId, initialListFinished ? refreshedText : extractedText) });
  });
  await page.goto('/#/cv/upload');
  await page.locator('input[type=file]').setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n') });
  await page.getByRole('dialog').getByRole('button', { name: 'Upload CV' }).click();
  const editor = page.getByLabel('CV source (Markdown)');
  await expect(editor).toHaveValue(extractedText);
  const draft = '# My unsaved draft\n\nKeep this text';
  await editor.fill(draft);
  const secondVersionResponse = page.waitForResponse(response => response.url().endsWith(`/${secondResume}/versions`));
  list.resolve();
  await secondVersionResponse;
  await expect(page.locator('.page-heading')).toContainText('refreshed.pdf');
  await expect(page.locator('#cv-preview')).toContainText('Unsaved changes');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  await expect(editor).toHaveValue(draft);
  await expect(page.locator('#cv-preview')).toContainText('Keep this text');
  await page.evaluate(() => { window.location.hash = '#/cv/version_test_2'; });
  await expect(editor).toHaveValue(secondText);
  await expect(page.locator('#cv-preview')).toContainText('Second version text');
  await page.evaluate(() => { window.location.hash = '#/cv/version_test_1'; });
  await expect(editor).toHaveValue(refreshedText);
});

test('extraction failure can be retried, with safe errors and status updates', async ({ page }) => {
  let state: 'failed' | 'queued' | 'processing' | 'ready' = 'failed';
  let rejectRetry = true;
  const detail = () => state === 'ready'
    ? version(versionId, resumeId, extractedText)
    : { ...version(versionId, resumeId), extractionStatus: state, extractionFailureCategory: state === 'failed' ? 'processing_unavailable' : null };
  await page.route('**/api/v1/resumes**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/resumes') return route.fulfill({ json: { data: [summary(resumeId, versionId, 'sample.pdf')], page: {} } });
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: [detail()] } });
    if (path.endsWith('/retry')) {
      if (rejectRetry) return route.fulfill({ status: 409, json: { detail: 'Retry is not available.' } });
      state = 'queued';
      return route.fulfill({ json: detail() });
    }
    return route.fulfill({ json: detail() });
  });
  await page.goto(`/#/cv/${versionId}`);
  const status = page.getByRole('region', { name: 'Extraction status' });
  await expect(status).toContainText('Failed');
  await expect(status).toContainText('temporarily unavailable');
  await page.getByRole('button', { name: 'Retry extraction' }).click();
  await expect(status.getByRole('alert')).toHaveText('Retry is not available. The retry limit may have been reached.');
  rejectRetry = false;
  await page.getByRole('button', { name: 'Retry extraction' }).click();
  await expect(status).toContainText('Queued');
  state = 'processing';
  await page.getByRole('button', { name: 'Refresh status' }).click();
  await expect(status).toContainText('Processing');
  state = 'ready';
  await page.getByRole('button', { name: 'Refresh status' }).click();
  await expect(status).toContainText('Ready');
  await expect(page.getByLabel('CV source (Markdown)')).toHaveValue(extractedText);
});

test('polling errors offer manual refresh without exposing server details', async ({ page }) => {
  await page.route('**/api/v1/resumes**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/resumes') return route.fulfill({ json: { data: [summary(resumeId, versionId, 'sample.pdf')], page: {} } });
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: [version(versionId, resumeId)] } });
    return route.fulfill({ status: 500, json: { detail: 'sensitive parser detail' } });
  });
  await page.goto(`/#/cv/${versionId}`);
  const status = page.getByRole('region', { name: 'Extraction status' });
  await expect(status.getByRole('alert')).toHaveText('Could not refresh extraction status.');
  await expect(status).toContainText('Automatic status updates stopped');
  await expect(status).not.toContainText('sensitive parser detail');
  await expect(page.getByRole('button', { name: 'Refresh status' })).toBeEnabled();
});

test('a polling timeout leaves a manual refresh available', async ({ page }) => {
  let ready = false;
  await page.clock.install();
  await page.route('**/api/v1/resumes**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/resumes') return route.fulfill({ json: { data: [summary(resumeId, versionId, 'sample.pdf')], page: {} } });
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: [version(versionId, resumeId)] } });
    return route.fulfill({ json: version(versionId, resumeId, ready ? extractedText : undefined) });
  });
  await page.goto(`/#/cv/${versionId}`);
  const status = page.getByRole('region', { name: 'Extraction status' });
  await expect(status).toContainText('Queued');
  await page.clock.fastForward(61_000);
  await expect(status).toContainText('Automatic status updates stopped');
  ready = true;
  await page.getByRole('button', { name: 'Refresh status' }).click();
  await expect(status).toContainText('Ready');
  await expect(page.getByLabel('CV source (Markdown)')).toHaveValue(extractedText);
});

test('browses versions and uploads another file without losing a draft', async ({ page }) => {
  const newerId = 'version_test_newer';
  const older = version(versionId, resumeId, extractedText);
  const newer = { ...version(newerId, resumeId, secondText), version: 2 };
  let uploaded = false;
  let failUpload = true;
  await page.route('**/api/v1/resumes**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/resumes') return route.fulfill({ json: { data: [summary(resumeId, versionId, 'sample.pdf')], page: { nextCursor: null, limit: 25 } } });
    if (path.endsWith('/versions') && route.request().method() === 'POST') {
      if (failUpload) return route.fulfill({ status: 503, json: { detail: 'Upload unavailable.' } });
      uploaded = true;
      return route.fulfill({ json: newer });
    }
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: uploaded ? [newer, older] : [older] } });
    return route.fulfill({ json: path.endsWith(newerId) ? newer : older });
  });
  await page.goto(`/#/cv/${versionId}`);
  const editor = page.getByLabel('CV source (Markdown)');
  await expect(editor).toHaveValue(extractedText);
  await editor.fill('Unsaved draft');
  const versions = page.getByRole('region', { name: 'CV versions' });
  await versions.locator('input[type=file]').setInputFiles({ name: 'new.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n') });
  await versions.getByRole('button', { name: 'Upload CV' }).click();
  await expect(versions.getByRole('alert')).toHaveText('Upload unavailable.');
  failUpload = false;
  await versions.getByRole('button', { name: 'Upload CV' }).click();
  await expect(versions.getByText('Version uploaded.', { exact: false })).toBeVisible();
  await expect(editor).toHaveValue('Unsaved draft');
  page.once('dialog', dialog => dialog.dismiss());
  await versions.getByRole('button', { name: `Open version ${newerId}` }).click();
  await expect(editor).toHaveValue('Unsaved draft');
  page.once('dialog', dialog => dialog.accept());
  await versions.getByRole('button', { name: `Open version ${newerId}` }).click();
  await expect(editor).toHaveValue(secondText);
  await page.reload();
  await expect(editor).toHaveValue(secondText);
  await page.getByRole('button', { name: `Open version ${versionId}` }).click();
  await expect(editor).toHaveValue(extractedText);
});
