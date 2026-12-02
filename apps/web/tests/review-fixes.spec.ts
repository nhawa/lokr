import { expect, test } from '@playwright/test';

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

test('interview controls reflect selection and require a focus area', async ({ page }) => {
  await page.goto('/#/interviews');
  const cv = page.getByLabel('CV for interview preparation');
  await cv.selectOption('CV02');
  await expect(cv).toHaveValue('CV02');
  await page.getByLabel('Execution').uncheck();
  await expect(page.getByRole('button', { name: 'Start practice' })).toBeDisabled();
  await page.getByLabel('Behavioural').check();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page.getByRole('heading', { name: 'Interview practice' })).toBeVisible();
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
  const secondVersionResponse = page.waitForResponse(response => response.url().endsWith(`/versions/${secondVersion}`));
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
  let failed = false;
  await page.route('**/api/v1/resumes**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/resumes') return route.fulfill({ json: { data: [summary(resumeId, versionId, 'sample.pdf')], page: {} } });
    if (!failed) { failed = true; return route.fulfill({ json: version(versionId, resumeId) }); }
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
