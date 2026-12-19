import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { seedActiveAPIConnection } from './helpers/ai-connections';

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

async function setupInterview(page: Page, evaluationFails = false) {
  const jobDescription = 'Build reliable TypeScript services.';
  const cvText = 'Built TypeScript services for customers.';
  const tips = { lookingFor: 'Clear evidence of delivery', pointsToCover: ['Your specific role'], framework: 'STARR', industry: { metrics: [], tools: [], terminology: [] }, mistakes: ['Vague claims'], proTip: 'Be concrete' };
  const question = { question: 'Describe your TypeScript work.', rationale: 'The role needs TypeScript.', talkingPoints: ['Explain a service you built.'], answerType: 'experience', answerStructure: 'Situation, task, action, result, reflection.', jobEvidence: 'TypeScript services', cvEvidence: 'Built TypeScript services', tips };
  const result = { questions: Array(8).fill(question) };
  const application = { id: 'application_test_1', jobId: 'job_test_1', resumeVersionId: versionId, status: 'interview', job: { title: 'Engineer', company: 'Example' }, resume: { label: 'Synthetic CV', version: 1 }, tailoredCv: null };
  const detail = { ...application, job: { ...application.job, description: jobDescription }, tailoredCv: null };
  const readyVersion = { ...version(versionId, resumeId, cvText), reviewStatus: 'reviewed', content: { parsedText: cvText, editedText: null, source: 'parsed', revision: 'revision_1', reviewedAt: timestamp } };
  const evaluation = { score: 82, strengths: ['Clear context'], improvements: ['Add a result'], missingPoints: [], relevance: 'Directly relevant', relevanceScore: 80, suggestedAnswer: 'Situation: [Describe a verified example.]' };
  let stored = { id: 'interview_test_1', applicationId: application.id, model: 'synthetic-model', questionCount: 8, language: 'job', cvSource: 'source', result, answers: Array(8).fill(''), answerState: Array(8).fill('draft'), evaluations: Array(8).fill(null), status: 'in_progress', completedAt: null, createdAt: timestamp, updatedAt: timestamp };
  let savedPayload: unknown;
  let savedAnswer: unknown;
  await seedActiveAPIConnection(page, { provider: 'openai', model: 'synthetic-model', apiKey: 'synthetic-key' });
  await page.route('**/api/v1/applications', route => route.fulfill({ json: { data: [application] } }));
  await page.route('**/api/v1/applications/application_test_1', route => route.fulfill({ json: detail }));
  await page.route('**/api/v1/interview-sessions', async route => {
    if (route.request().method() === 'POST') {
      savedPayload = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: stored });
    }
    return route.fulfill({ json: { data: savedPayload ? [stored] : [] } });
  });
  await page.route('**/api/v1/interview-sessions/interview_test_1/**', async route => {
    const body = route.request().postDataJSON();
    if (route.request().url().endsWith('/answer')) {
      savedAnswer = body;
      stored = { ...stored, answers: stored.answers.map((value, i) => i === body.index ? body.text : value), answerState: stored.answerState.map((value, i) => i === body.index ? 'submitted' : value) };
      return route.fulfill({ json: stored });
    }
    stored = { ...stored, answerState: stored.answerState.map((value, i) => i === body.index ? 'evaluated' : value), evaluations: stored.evaluations.map((value, i) => i === body.index ? evaluation : value) };
    return route.fulfill({ json: stored });
  });
  await page.route('**/api/v1/resumes**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith(`/versions/${versionId}`)) return route.fulfill({ json: readyVersion });
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: [readyVersion] } });
    return route.fulfill({ json: { data: [summary(resumeId, versionId, 'Synthetic CV')], page: { nextCursor: null } } });
  });
  await page.route('https://api.openai.com/v1/chat/completions', async route => {
    const requestBody = route.request().postDataJSON();
    const isEvaluation = requestBody.messages[0].content.startsWith('Evaluate');
    if (evaluationFails && isEvaluation) return route.fulfill({ status: 500, json: { error: { message: 'Synthetic provider failure' } } });
    const content = isEvaluation ? evaluation : result;
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(content) } }] } });
  });
  return { application, result, question, jobDescription, cvText, evaluation, getSavedPayload: () => savedPayload, getSavedAnswer: () => savedAnswer };
}

test('interview run starts from an application, evaluates answers, and enables Next', async ({ page }, testInfo) => {
  const data = await setupInterview(page);
  await page.goto('/#/interviews');
  await expect(page.getByRole('heading', { name: 'Interview preparation' })).toBeVisible();
  await page.locator('select').nth(0).selectOption(data.application.id);
  await expect(page.getByText('CV sent: Source CV Synthetic CV v1')).toBeVisible();
  await page.getByLabel('Questions').selectOption('8');
  await page.getByRole('checkbox', { name: /I consent/ }).check();
  const createResponse = page.waitForResponse(response => response.url().includes('/api/v1/interview-sessions') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Start interview' }).click();
  expect((await createResponse).status()).toBe(201);
  await expect(page.getByRole('heading', { name: data.question.question })).toBeVisible();
  await expect(page.getByText('What they’re looking for')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  expect(data.getSavedPayload()).toMatchObject({ applicationId: data.application.id, consent: true, questionCount: 8, cvSource: 'source', result: data.result });
  expect(JSON.stringify(data.getSavedPayload())).not.toContain(data.cvText);
  expect(JSON.stringify(data.getSavedPayload())).not.toContain('synthetic-key');
  await page.screenshot({ path: 'test-results/interview-run-desktop.png', fullPage: true });
  await testInfo.attach('interview-run-desktop', { path: 'test-results/interview-run-desktop.png', contentType: 'image/png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('tablist', { name: 'Interview panels' })).toBeVisible();
  await page.screenshot({ path: 'test-results/interview-run-mobile.png', fullPage: true });
  await testInfo.attach('interview-run-mobile', { path: 'test-results/interview-run-mobile.png', contentType: 'image/png' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel('Your answer').fill('I built a TypeScript service.');
  await page.getByRole('checkbox', { name: /I consent/ }).check();
  await page.getByRole('button', { name: 'Submit for feedback' }).click();
  await expect(page.getByText(/Score: 82\/100/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  expect(data.getSavedAnswer()).toEqual({ index: 0, text: 'I built a TypeScript service.' });
});

test('failed interview evaluation keeps the saved draft and blocks Next', async ({ page }) => {
  const data = await setupInterview(page, true);
  await page.goto('/#/interviews');
  await page.locator('select').nth(0).selectOption(data.application.id);
  await page.getByRole('checkbox', { name: /I consent/ }).check();
  await page.getByRole('button', { name: 'Start interview' }).click();
  await expect(page.getByRole('heading', { name: data.question.question })).toBeVisible();
  await page.getByLabel('Your answer').fill('A saved synthetic answer.');
  await page.getByRole('checkbox', { name: /I consent/ }).check();
  await page.getByRole('button', { name: 'Submit for feedback' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Question' }).getByRole('alert')).toContainText('Your answer is saved. Retry when ready.');
  await expect(page.getByLabel('Your answer')).toHaveValue('A saved synthetic answer.');
  await expect(page.getByRole('button', { name: 'Retry evaluation' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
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
