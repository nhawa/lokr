import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
});

test('shows the saved source CV verdict and keeps the role summary without a match', async ({ page }, testInfo) => {
  const timestamp = '2026-01-02T00:00:00.000Z';
  const application = {
    id: 'application-fit', jobId: 'job-synthetic', resumeVersionId: 'version-synthetic', status: 'saved', nextAction: null,
    createdAt: timestamp, updatedAt: timestamp, events: [],
    job: { title: 'Backend Engineer', company: 'Example Labs', description: 'Build payment integrations and maintain reliable backend services.', sourceUrl: 'https://example.com/jobs/backend' },
    resume: { label: 'Synthetic CV', version: 2 },
    tailoredCv: { draftId: 'draft-synthetic', revision: 'revision-synthetic', reviewedAt: null, text: 'Synthetic CV' },
  };
  const criteria = [
    { requirement: 'Ledger reconciliation', status: 'not_found', evidence: '' },
    { requirement: 'Java and GraphQL', status: 'partial', evidence: 'Built Java services' },
    { requirement: 'Payment integrations', status: 'supported', evidence: 'Integrated two payment providers' },
    { requirement: 'Work eligibility', status: 'unclear', evidence: '', evidenceIssue: 'unverified_provider_quote' },
  ];
  let match: { score: number | null; completedAt: string; result: { criteria: typeof criteria } } | null = { score: 50, completedAt: timestamp, result: { criteria } };
  await page.route('**/api/v1/applications/application-fit', route => route.fulfill({ json: { ...application, match } }));
  await page.route('**/api/v1/tailored-cvs**', route => route.fulfill({ json: { data: [] } }));
  await page.route('https://example.com/jobs/backend', route => route.fulfill({ body: 'Synthetic job posting', contentType: 'text/plain' }));
  await page.goto('/#/applications/application-fit');
  const jobLink = page.getByRole('link', { name: 'Open job posting' });
  await expect(jobLink).toHaveAttribute('href', 'https://example.com/jobs/backend');
  await expect(jobLink).toHaveAttribute('target', '_blank');
  await expect(jobLink).toHaveAttribute('rel', 'noopener noreferrer');
  await page.getByRole('region', { name: 'Application details' }).screenshot({ path: 'test-results/application-job-link-synthetic.png' });
  const [posting] = await Promise.all([page.waitForEvent('popup'), jobLink.click()]);
  await expect(posting).toHaveURL('https://example.com/jobs/backend');
  await posting.close();
  const fit = page.getByRole('region', { name: 'Application fit' });
  await expect(fit.getByText('2.5/5')).toBeVisible();
  await expect(fit.getByText('Not an assessment of the tailored CV', { exact: false })).toBeVisible();
  await expect(fit).toContainText('3 of 4 criteria included in the score');
  await expect(fit).toContainText('could not be verified against the CV');
  await expect(fit.getByRole('heading', { name: 'What would change this score' })).toBeVisible();
  await expect(fit.getByRole('button')).toHaveCount(0);
  await page.getByRole('link', { name: 'Tailored CV', exact: true }).click();
  const requirements = page.getByRole('region', { name: 'Tailoring match requirements' });
  for (const [index, heading] of ['Holding it down', 'Close calls', 'Working for you', 'Check before you trust it'].entries()) {
    await expect(requirements.locator('section').filter({ has: page.getByRole('heading', { name: heading }) })).toContainText(criteria[index]!.requirement);
  }
  await expect(requirements.getByText('CV evidence: “Integrated two payment providers”')).toBeVisible();
  await expect(requirements.getByRole('heading', { name: 'CV match insights' })).toBeVisible();
  await expect(requirements.getByRole('button', { name: 'Toggle tailoring focus for Ledger reconciliation' })).toBeVisible();
  await expect(requirements.getByRole('button', { name: 'Toggle tailoring focus for Payment integrations' })).toHaveCount(0);
  await requirements.screenshot({ path: 'test-results/tailored-match-requirements-synthetic.png' });
  await page.getByRole('link', { name: 'Back to application' }).click();
  const role = fit.getByText(application.job.description);
  await expect(role).toBeVisible();
  await fit.screenshot({ path: testInfo.outputPath('application-fit.png') });
  await fit.getByText('Role summary').click();
  await expect(role).toBeHidden();
  await fit.getByText('Role summary').press('Enter');
  await expect(role).toBeVisible();
  match = { score: null, completedAt: timestamp, result: { criteria: [criteria[3]!] } };
  await page.reload();
  await expect(fit.getByText('Score unavailable')).toBeVisible();
  await page.getByRole('link', { name: 'Tailored CV', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Tailoring match requirements' }).getByText('Work eligibility')).toBeVisible();
  await page.getByRole('link', { name: 'Back to application' }).click();
  application.job.sourceUrl = '';
  match = null;
  await page.reload();
  await expect(page.getByRole('link', { name: 'Open job posting' })).toHaveCount(0);
  await expect(fit.getByRole('link', { name: 'Run CV Match for this application.' })).toHaveAttribute('href', '#/applications/application-fit/cv-match');
  await expect(fit.getByText('What would change this score')).toHaveCount(0);
  await expect(role).toBeVisible();
});

test('uses application match requirements as confirmed tailored draft priorities', async ({ page }) => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const cv = 'Synthetic Candidate\n\nSummary\nBuilt TypeScript services.';
  const version = { id: 'version-synthetic', resumeId: 'resume-synthetic', version: 1, document: { filename: 'synthetic.pdf', mimeType: 'application/pdf', byteSize: 9, checksum: `sha256:${'a'.repeat(64)}`, uploadedAt: timestamp }, extractionStatus: 'ready', reviewStatus: 'reviewed', extractionFailureCategory: null, content: { parsedText: cv, editedText: null, source: 'parsed', revision: 'revision-synthetic', reviewedAt: timestamp }, createdAt: timestamp, updatedAt: timestamp };
  const application = { id: 'application-focus', jobId: 'job-synthetic', resumeVersionId: version.id, status: 'saved', nextAction: null, createdAt: timestamp, updatedAt: timestamp, events: [], job: { title: 'Engineer', company: 'Example', description: 'Build TypeScript services and support data migrations.' }, resume: { label: 'Synthetic CV', version: 1 }, match: { score: 25, completedAt: timestamp, result: { criteria: [{ requirement: 'Build TypeScript services', status: 'partial', evidence: 'Built TypeScript services' }, { requirement: 'support data migrations', status: 'not_found', evidence: '' }] } } };
  let calls = 0;
  let releaseProvider!: () => void;
  const pendingProvider = new Promise<void>(resolve => { releaseProvider = resolve; });
  await page.addInitScript(() => localStorage.setItem('lokr.ai.custom.connection', JSON.stringify({ baseURL: 'https://provider.example/v1', model: 'synthetic-model', apiKey: 'synthetic-key' })));
  await page.route('**/api/v1/applications/application-focus', route => route.fulfill({ json: application }));
  await page.route('**/api/v1/resumes**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith(`/versions/${version.id}`)) return route.fulfill({ json: version });
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: [version, { ...version, id: 'other-version', version: 2 }] } });
    return route.fulfill({ json: { data: [{ id: version.resumeId, label: 'Synthetic CV' }], page: { nextCursor: null } } });
  });
  await page.route('**/api/v1/ai-connections', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/tailored-cvs**', route => route.fulfill({ json: { data: [] } }));
  await page.route('https://provider.example/v1/chat/completions', async route => {
    calls++;
    if (calls === 1) {
      await pendingProvider;
      return route.fulfill({ status: 503, json: { error: 'Synthetic failure' } });
    }
    const data = JSON.parse(route.request().postDataJSON().messages[1].content);
    expect(data.user_confirmed_focus).toEqual([{ claim: 'Built TypeScript services', original_job_requirement: 'Build TypeScript services' }]);
    const paragraph = (text: string, evidence: string | null) => ({ kind: 'paragraph', text, evidence, company: null, role: null, source_date_quote: null, items: [] });
    return route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ sections: [{ heading: null, kind: 'header', blocks: [paragraph('Synthetic Candidate', 'Synthetic Candidate')] }, { heading: 'Summary', kind: 'section', blocks: [paragraph('Built TypeScript services.', 'Built TypeScript services')] }] }) } }] } });
  });
  await page.goto('/#/applications/application-focus');
  await expect(page.getByRole('region', { name: 'Application fit' }).getByRole('button')).toHaveCount(0);
  await page.getByRole('link', { name: 'Tailored CV', exact: true }).click();
  const select = page.getByRole('button', { name: 'Toggle tailoring focus for Build TypeScript services' });
  await select.click();
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  const other = page.getByRole('button', { name: 'Toggle tailoring focus for support data migrations' });
  await other.click();
  await other.click();
  await expect(page.getByText('1/12 selected', { exact: false })).toBeVisible();
  await page.getByRole('region', { name: 'Tailoring match requirements' }).screenshot({ path: 'test-results/application-match-focus-synthetic.png' });
  await page.getByRole('button', { name: 'Create tailored draft' }).click();
  await page.getByRole('button', { name: 'Cancel generation' }).click();
  expect(calls).toBe(0);
  await page.getByRole('button', { name: 'Create tailored draft' }).click();
  await page.getByRole('combobox', { name: /Source CV/ }).selectOption(version.resumeId);
  await page.getByRole('combobox', { name: /Reviewed version/ }).selectOption('other-version');
  await expect(page.getByRole('alert').filter({ hasText: 'same reviewed CV version' })).toBeVisible();
  await page.getByRole('combobox', { name: /Reviewed version/ }).selectOption(version.id);
  await page.getByLabel('Edit tailoring point for Build TypeScript services').click();
  await page.getByLabel('Edit tailoring point: Build TypeScript services').fill('Built TypeScript services');
  await page.getByRole('checkbox', { name: /I agree to send this CV text/ }).check();
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Before generating a draft:' })).toContainText('Confirm that all selected tailoring points are true.');
  expect(calls).toBe(0);
  await page.getByRole('checkbox', { name: /I confirm these tailoring points are true/ }).check();
  await page.getByRole('button', { name: 'Generate draft' }).click();
  const agreement = page.getByRole('checkbox', { name: /I agree to send this CV text/ });
  await expect(page.getByRole('status').filter({ hasText: 'Generating draft with AI provider' })).toBeVisible();
  const spinner = page.getByRole('status').filter({ hasText: 'Generating draft with AI provider' }).locator('svg');
  await expect(spinner).toHaveCSS('animation-name', 'spin');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(spinner).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(agreement).toBeChecked();
  await expect(agreement).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Generating draft…' })).toBeDisabled();
  await expect(page.getByRole('alert').filter({ hasText: 'Before generating a draft:' })).toHaveCount(0);
  await page.getByRole('status').filter({ hasText: 'Generating draft with AI provider' }).screenshot({ path: 'test-results/tailored-generation-synthetic.png' });
  await agreement.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/tailored-generation-form-synthetic.png' });
  releaseProvider();
  await expect(page.getByRole('alert').filter({ hasText: 'HTTP 503' })).toBeVisible();
  await expect(agreement).not.toBeChecked();
  await expect(page.getByRole('alert').filter({ hasText: 'Before generating a draft:' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Before generating a draft:' })).toContainText('Agree to send the disclosed data');
  expect(calls).toBe(1);
  await agreement.check();
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByText('Draft generated. Compare it with the source, then save it.')).toBeVisible();
  expect(calls).toBe(2);
});
test('explains missing prerequisites without sending data when generating a draft', async ({ page }) => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const application = { id: 'missing-inputs', jobId: 'job-synthetic', resumeVersionId: 'version-synthetic', status: 'saved', nextAction: null, createdAt: timestamp, updatedAt: timestamp, events: [], match: null, job: { title: 'Engineer', company: 'Example', description: '' }, resume: { label: 'Synthetic CV', version: 1 } };
  let providerCalls = 0;
  await page.route('**/api/v1/applications/missing-inputs', route => route.fulfill({ json: application }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
  await page.route('**/api/v1/ai-connections', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/tailored-cvs**', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/chat/completions', route => { providerCalls++; return route.abort(); });
  await page.goto('/#/applications/missing-inputs/tailored-cv');
  await page.getByRole('button', { name: 'Create tailored draft' }).click();
  const generate = page.getByRole('button', { name: 'Generate draft' });
  await expect(generate).toBeEnabled();
  await generate.click();
  const validation = page.getByRole('alert').filter({ hasText: 'Before generating a draft:' });
  await expect(validation).toContainText('Choose a source CV.');
  await expect(validation).toContainText('Configure an AI model and browser key');
  await expect(validation).toContainText('Save a job description');
  expect(providerCalls).toBe(0);
});


test('creates from a saved job, updates status and note, and reloads history', async ({ page }) => {
  const job = { id: 'job-1', title: 'Engineer', company: 'Example Co', description: 'Build things', sourceUrl: '' };
  const resume = { id: 'resume-1', label: 'Engineering CV' };
  const version = { id: 'version-1', resumeId: resume.id, version: 2, createdAt: '2026-01-01T00:00:00.000Z' };
  const timestamp = '2026-01-01T00:00:00.000Z';
  let application: { id: string; jobId: string; resumeVersionId: string; status: string; createdAt: string; updatedAt: string; job: { title: string; company: string; description: string }; resume: { label: string; version: number } } | null = null;
  const events: object[] = [];
  const mutations: object[] = [];
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [job] } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [resume], page: { nextCursor: null } } }));
  await page.route('**/api/v1/resumes/resume-1/versions', route => route.fulfill({ json: { data: [{ ...version, extractionStatus: 'ready', reviewStatus: 'reviewed', extractionFailureCategory: null, content: { parsedText: 'Synthetic source CV', editedText: null, source: 'parsed', revision: 'revision-12345678', reviewedAt: timestamp }, updatedAt: timestamp, document: { filename: 'synthetic.pdf', mimeType: 'application/pdf', byteSize: 1, checksum: `sha256:${'a'.repeat(64)}`, uploadedAt: timestamp } }] } }));
  await page.route('**/api/v1/tailored-cvs?**', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/applications**', async route => {
    const req = route.request();
    if (req.method() === 'POST') {
      mutations.push(req.postDataJSON());
      application = { id: 'application-1', jobId: job.id, resumeVersionId: version.id, status: 'saved', createdAt: timestamp, updatedAt: timestamp, job: { title: job.title, company: job.company, description: job.description }, resume: { label: resume.label, version: version.version } };
      return route.fulfill({ status: 201, json: application });
    }
    if (req.method() === 'PATCH' && application) {
      const input = req.postDataJSON() as { status: string; note: string };
      mutations.push(input);
      events.push({ id: 'event-1', type: 'status_changed', oldStatus: application.status, newStatus: input.status, note: null, createdAt: timestamp }, { id: 'event-2', type: 'note', oldStatus: null, newStatus: null, note: input.note, createdAt: timestamp });
      application = { ...application, status: input.status };
      return route.fulfill({ json: application });
    }
    if (req.url().endsWith('/application-1')) return route.fulfill({ json: { ...application, events } });
    return route.fulfill({ json: { data: application ? [application] : [] } });
  });
  await page.goto('/#/applications');
  await expect(page.getByText('No applications yet. Create one from a saved job.')).toBeVisible();
  await page.goto('/#/jobs/job-1');
  await page.getByRole('link', { name: 'Create application' }).click();
  await expect(page.getByLabel('Saved job')).toHaveValue(job.id);
  await page.getByLabel('CV version').selectOption(version.id);
  await page.getByRole('button', { name: 'Create application' }).click();
  await expect(page.getByRole('combobox', { name: 'Application status' })).toHaveValue('saved');
  const details = page.getByRole('region', { name: 'Application details' });
  await details.screenshot({ path: 'test-results/application-detail-compact-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await details.screenshot({ path: 'test-results/application-detail-compact-mobile.png' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('combobox', { name: /Application status/ }).selectOption('interview');
  await page.getByLabel('Add note').fill('Interview scheduled');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved → Interview')).toBeVisible();
  await expect(page.getByText('Interview scheduled')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Application status' })).toHaveValue('interview');
  await page.getByRole('button', { name: 'Preview CV' }).click();
  await expect(page.frameLocator('iframe[title="Tailored CV preview"]').getByText('Synthetic source CV')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Interview scheduled')).toBeVisible();
  await page.getByRole('link', { name: 'Back to applications' }).click();
  await expect(page.getByRole('link', { name: /Engineer/ })).toContainText('Interview');
  expect(mutations).toEqual([{ jobId: job.id, resumeVersionId: version.id }, { status: 'interview', note: 'Interview scheduled' }]);
});

test('selects a saved tailored CV for the selected job and records its snapshot', async ({ page }) => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const jobs = [{ id: 'job-1', title: 'Engineer', company: 'Example', description: 'Build systems.' }, { id: 'job-2', title: 'Designer', company: 'Example', description: 'Design systems.' }];
  const draft = { id: 'draft-2', resumeVersionId: 'version-1', revision: 'revision-2', reviewedAt: null, createdAt: timestamp };
  const snapshot = { draftId: draft.id, revision: draft.revision, reviewedAt: null, text: 'Synthetic tailored CV\nExperience' };
  const application = { id: 'application-1', jobId: 'job-2', resumeVersionId: 'version-1', tailoredCv: snapshot, status: 'saved', createdAt: timestamp, updatedAt: timestamp, nextAction: null, job: jobs[1], resume: { label: 'Synthetic CV', version: 1 }, events: [] };
  let payload: unknown;
  let attempts = 0;
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: jobs } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [{ id: 'resume-1', label: 'Synthetic CV' }], page: { nextCursor: null } } }));
  await page.route('**/api/v1/resumes/resume-1/versions', route => route.fulfill({ json: { data: [{ id: 'version-1', version: 1 }] } }));
  await page.route('**/api/v1/tailored-cvs?**', route => {
    const jobId = new URL(route.request().url()).searchParams.get('jobId');
    if (jobId === 'job-1') return route.fulfill({ json: { data: [{ ...draft, id: 'draft-1', reviewedAt: timestamp }] } });
    if (++attempts === 1) return route.fulfill({ status: 503, json: { detail: 'Temporarily unavailable' } });
    return route.fulfill({ json: { data: [draft, { ...draft, id: 'archived-draft', resumeVersionId: 'archived-version' }] } });
  });
  await page.route('**/api/v1/applications**', route => {
    if (route.request().method() === 'POST') {
      payload = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: application });
    }
    return route.fulfill({ json: route.request().url().endsWith('/application-1') ? application : { data: [application] } });
  });
  await page.goto('/#/applications/new');
  await page.getByLabel('Saved job').selectOption('job-1');
  await expect(page.getByRole('option', { name: /Tailored.*Reviewed/ })).toBeAttached();
  await page.getByLabel('CV version').selectOption('draft:draft-1');
  await page.getByLabel('Saved job').selectOption('job-2');
  await expect(page.getByLabel('CV version')).toHaveValue('');
  await expect(page.getByRole('alert').filter({ hasText: 'Temporarily unavailable' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry tailored CVs' }).click();
  await expect(page.getByRole('option', { name: /Tailored.*Not reviewed/ })).toBeAttached();
  await expect(page.locator('option[value="draft:archived-draft"]')).toHaveCount(0);
  await page.getByLabel('CV version').selectOption('draft:draft-2');
  await expect(page.getByText('Not reviewed: this saved tailored CV has not been reviewed.')).toBeVisible();
  await page.screenshot({ path: 'test-results/application-tailored-selection-synthetic.png' });
  await page.getByRole('button', { name: 'Create application' }).click();
  await expect(page.getByText(/Tailored CV · Not reviewed/)).toBeVisible();
  expect(payload).toEqual({ jobId: 'job-2', resumeVersionId: 'version-1', tailoredDraftId: 'draft-2', tailoredDraftRevision: 'revision-2' });
  await page.getByRole('button', { name: 'Preview CV' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Saved tailored CV preview')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Download PDF' })).toBeDisabled();
  await expect(page.getByRole('dialog').getByText('This attached CV was not reviewed when it was saved.')).toBeVisible();
  await expect(page.frameLocator('iframe[title="Tailored CV preview"]').getByText('Synthetic tailored CV')).toBeVisible();
  await page.screenshot({ path: 'test-results/application-cv-preview-synthetic.png' });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Preview CV' })).toBeFocused();
  await expect(page.getByText('Interview preparation uses the source CV, not this tailored snapshot.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Preview CV' }).click();
  await expect(page.frameLocator('iframe[title="Tailored CV preview"]').getByText('Synthetic tailored CV')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Back to applications' }).click();
  await expect(page.getByRole('link', { name: /Designer/ })).toContainText('Tailored CV');
});

test('downloads the reviewed application snapshot through its own export route', async ({ page }) => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const application = {
    id: 'application-synthetic', jobId: 'job-synthetic', resumeVersionId: 'version-synthetic', status: 'saved', nextAction: null,
    createdAt: timestamp, updatedAt: timestamp, events: [], match: null,
    job: { title: 'Engineer', company: 'Example', description: 'Build services.' }, resume: { label: 'Synthetic CV', version: 1 },
    tailoredCv: { draftId: 'deleted-draft', revision: 'original-revision', reviewedAt: timestamp, text: 'Original attached synthetic CV' },
  };
  let exports = 0;
  await page.route('**/api/v1/applications/application-synthetic/tailored-cv/export', route => {
    exports++;
    expect(route.request().method()).toBe('GET');
    expect(new URL(route.request().url()).search).toBe('');
    return route.fulfill({ contentType: 'application/pdf', body: '%PDF-synthetic-snapshot' });
  });
  await page.route('**/api/v1/applications/application-synthetic', route => route.fulfill({ json: application }));
  await page.goto('/#/applications/application-synthetic');
  await page.getByRole('button', { name: 'Preview CV' }).click();
  const preview = page.getByRole('dialog', { name: 'Saved tailored CV preview' });
  await expect(preview.frameLocator('iframe').getByText('Original attached synthetic CV')).toBeVisible();
  const download = page.waitForEvent('download');
  await preview.getByRole('button', { name: 'Download PDF' }).click();
  expect((await download).suggestedFilename()).toBe('tailored-cv.pdf');
  expect(exports).toBe(1);
});

test('identifies the attached draft and distinguishes its saved snapshot after edits or deletion', async ({ page }) => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  let draft = { id: 'draft-attached', jobId: 'job-synthetic', resumeId: 'resume-synthetic', resumeVersionId: 'version-synthetic', sourceRevision: 'source-revision', model: 'synthetic', revision: 'revision-original', reviewedAt: timestamp as string | null, createdAt: timestamp, sourceText: 'Built a service.', blocks: [{ text: 'Built a service.', evidence: 'Built a service.' }] };
  let present = true;
  let attached: { draftId: string; revision: string; reviewedAt: string | null; text: string } | null = { draftId: draft.id, revision: draft.revision, reviewedAt: timestamp, text: 'Original attached snapshot.' };
  const other = { ...draft, id: 'draft-other', model: 'other-model' };
  const application = { id: 'application-history', jobId: draft.jobId, resumeVersionId: draft.resumeVersionId, status: 'saved', nextAction: null, createdAt: timestamp, updatedAt: timestamp, events: [], match: null, job: { title: 'Engineer', company: 'Example', description: 'Build services.' }, resume: { label: 'Synthetic CV', version: 1 } };
  await page.route('**/api/v1/applications/application-history', route => route.fulfill({ json: { ...application, tailoredCv: attached } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
  await page.route('**/api/v1/tailored-cvs**', route => {
    const request = route.request();
    if (request.method() === 'DELETE') { present = false; return route.fulfill({ status: 204 }); }
    if (request.method() === 'PATCH') { draft = { ...draft, revision: 'revision-updated', reviewedAt: null, blocks: request.postDataJSON().blocks }; return route.fulfill({ json: draft }); }
    return route.fulfill({ json: new URL(request.url()).searchParams.has('jobId') ? { data: present ? [draft, other] : [other] } : draft });
  });
  await page.goto('/#/applications/application-history/tailored-cv');
  const history = page.getByRole('heading', { name: 'Draft history' }).locator('..');
  const row = history.locator('li').filter({ hasText: 'Used by this application' });
  await expect(row).toContainText('synthetic');
  await expect(history.getByText('Used by this application')).toHaveCount(1);
  await expect(row.getByText('This draft has changed since it was attached.', { exact: false })).toHaveCount(0);
  await history.screenshot({ path: 'test-results/application-attached-draft-synthetic.png' });
  await row.getByRole('button', { name: 'Open draft' }).click();
  await page.getByRole('region', { name: 'Tailored draft editor' }).locator('textarea').first().fill('Built a reliable service.');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(row.getByText('This draft has changed since it was attached.', { exact: false })).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Delete draft' }).click();
  await expect(history.getByText('The attached draft is no longer in this history.', { exact: false })).toBeVisible();
  await expect(history.getByText('Used by this application')).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to application' }).click();
  await page.getByRole('button', { name: 'Preview CV' }).click();
  await expect(page.getByRole('dialog', { name: 'Saved tailored CV preview' }).frameLocator('iframe').getByText('Original attached snapshot.')).toBeVisible();
  await page.keyboard.press('Escape');
  attached = null; present = true;
  await page.reload();
  await page.getByRole('link', { name: 'Tailored CV', exact: true }).click();
  await expect(history.getByText('Used by this application')).toHaveCount(0);
  await expect(history.getByText('The attached draft is no longer in this history.', { exact: false })).toHaveCount(0);
});

test('loads cover-letter drafts once per open, retries errors and cancels on exit', async ({ page }) => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const draft = { id: 'draft-synthetic', jobId: 'job-synthetic', resumeId: 'resume-synthetic', resumeVersionId: 'version-synthetic', revision: 'revision-synthetic', reviewedAt: timestamp, createdAt: timestamp, model: 'synthetic' };
  const application = { id: 'application-requests', jobId: draft.jobId, resumeVersionId: draft.resumeVersionId, status: 'saved', nextAction: null, createdAt: timestamp, updatedAt: timestamp, events: [], match: null, job: { title: 'Engineer', company: 'Example', description: 'Build services.' }, resume: { label: 'Synthetic CV', version: 1 } };
  const { promise: started, resolve: markStarted } = Promise.withResolvers<void>();
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  let calls = 0;
  await page.route('**/api/v1/applications/application-requests', route => route.fulfill({ json: application }));
  await page.route('**/api/v1/tailored-cvs?**', async route => {
    calls++;
    if (calls === 1) return route.fulfill({ status: 503, json: { detail: 'Drafts temporarily unavailable.' } });
    if (calls === 3) { markStarted(); await released; }
    await route.fulfill({ json: { data: [draft] } }).catch(() => {});
  });
  await page.goto('/#/applications/application-requests/cover-letter');
  await expect(page.getByRole('alert').filter({ hasText: 'Drafts temporarily unavailable.' })).toBeVisible();
  expect(calls).toBe(1);
  await page.getByRole('button', { name: 'Retry loading drafts' }).click();
  await expect(page.getByRole('combobox', { name: 'Tailored CV' })).toBeVisible();
  expect(calls).toBe(2);
  await page.getByRole('link', { name: 'Back to application' }).click();
  await page.getByRole('link', { name: 'Cover letter', exact: true }).click();
  await started;
  const canceled = page.waitForEvent('requestfailed', request => request.url().includes('/api/v1/tailored-cvs?'));
  await page.getByRole('link', { name: 'Back to application' }).click();
  await canceled;
  release();
  expect(calls).toBe(3);
});

test('opens tailored CV and cover letter as separate application pages', async ({ page }) => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const draft = { id: 'draft-synthetic', jobId: 'job-synthetic', resumeId: 'resume-synthetic', resumeVersionId: 'version-synthetic', sourceRevision: 'source-revision', model: 'synthetic', revision: 'draft-revision', reviewedAt: timestamp, createdAt: timestamp, sourceText: 'Built a service.', blocks: [{ text: 'Built a service.', evidence: 'Built a service.' }] };
  const application = { id: 'application-synthetic', jobId: draft.jobId, resumeVersionId: draft.resumeVersionId, status: 'saved', nextAction: null, createdAt: timestamp, updatedAt: timestamp, events: [], match: null, job: { title: 'Engineer', company: 'Example', description: 'Build services.' }, resume: { label: 'Synthetic CV', version: 1 }, tailoredCv: { draftId: draft.id, revision: 'original-revision', reviewedAt: timestamp, text: 'Original attached snapshot.' } };
  let savedLetter: string | null = null;
  let letterGets = 0;
  page.on('request', request => { if (request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/cover-letter')) letterGets++; });
  await page.addInitScript(() => localStorage.setItem('lokr.ai.custom.connection', JSON.stringify({ baseURL: 'https://provider.example/v1', model: 'synthetic', apiKey: 'synthetic-key' })));
  await page.route('**/api/v1/applications/application-synthetic', route => route.fulfill({ json: application }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
  await page.route('**/api/v1/tailored-cvs**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/cover-letter')) {
      expect(url.pathname).toBe('/api/v1/tailored-cvs/draft-synthetic/cover-letter');
      if (route.request().method() === 'PUT') savedLetter = route.request().postDataJSON().text;
      return route.fulfill({ json: { text: savedLetter } });
    }
    return route.fulfill({ json: url.searchParams.has('jobId') ? { data: [{ ...draft, hasCoverLetter: savedLetter !== null }] } : draft });
  });
  await page.route('https://provider.example/v1/chat/completions', route => route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ text: 'I built a service.' }) } }] } }));
  await page.goto('/#/applications/application-synthetic');
  await expect(page.getByRole('region', { name: 'Tailored CV workspace' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Tailored CV', exact: true }).click();
  await expect(page).toHaveURL(/\/tailored-cv$/);
  const workspace = page.getByRole('region', { name: 'Tailored CV workspace' });
  await expect(workspace).toContainText('Changes to drafts here do not change the CV snapshot attached to this application.');
  await workspace.getByRole('button', { name: 'Open draft' }).click();
  await expect(workspace.getByRole('link', { name: 'Generate cover letter' })).toBeVisible();
  await page.screenshot({ path: 'test-results/application-tailored-page-synthetic.png', fullPage: true });
  await workspace.getByRole('textbox').first().fill('Unsaved truthful edit.');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('link', { name: 'Back to application' }).click();
  await expect(workspace.getByRole('textbox').first()).toHaveValue('Unsaved truthful edit.');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('link', { name: 'Back to application' }).click();
  await page.getByRole('link', { name: 'Cover letter', exact: true }).click();
  await expect(page).toHaveURL(/\/cover-letter$/);
  await page.getByRole('button', { name: 'Use this tailored CV' }).click();
  const letter = page.getByRole('region', { name: 'Cover letter editor' });
  await expect(letter.getByRole('button', { name: 'Write a cover letter' })).toBeVisible();
  expect(letterGets).toBe(1);
  await letter.getByRole('checkbox').check();
  await letter.getByRole('button', { name: 'Generate cover letter' }).click();
  await expect(letter.getByLabel('Cover letter draft')).toHaveValue('I built a service.');
  await page.screenshot({ path: 'test-results/application-cover-letter-page-synthetic.png', fullPage: true });
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('link', { name: 'Back to application' }).click();
  await expect(letter).toBeVisible();
  await letter.getByRole('button', { name: 'Save cover letter' }).click();
  await expect(letter.getByText('Cover letter saved.')).toBeVisible();
  await page.getByRole('link', { name: 'Back to application' }).click();
  await page.getByRole('link', { name: 'Cover letter', exact: true }).click();
  await expect(letter.getByLabel('Cover letter draft')).toHaveValue('I built a service.');
  const generateBox = await letter.getByRole('button', { name: 'Generate cover letter' }).boundingBox();
  const draftBox = await letter.getByLabel('Cover letter draft').boundingBox();
  expect(generateBox!.y + generateBox!.height).toBeLessThan(draftBox!.y);
  expect(letterGets).toBe(2);
  await expect(page.getByRole('button', { name: 'Use this tailored CV' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/application-saved-cover-letter-synthetic.png', fullPage: true });
  await page.getByRole('link', { name: 'Back to application' }).click();
  await expect(page.getByRole('heading', { name: 'Application detail' })).toBeVisible();
  await page.getByRole('button', { name: 'Preview CV' }).click();
  await expect(page.getByRole('dialog', { name: 'Saved tailored CV preview' }).frameLocator('iframe').getByText('Original attached snapshot.')).toBeVisible();
});
test('opens a saved letter from an unreviewed draft and protects edits when switching', async ({ page }) => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const base = { jobId: 'job-synthetic', resumeId: 'resume-synthetic', resumeVersionId: 'version-synthetic', sourceRevision: 'source-revision', model: 'synthetic', revision: 'draft-revision', reviewedAt: timestamp, createdAt: timestamp, sourceText: 'Built a service.', blocks: [{ text: 'Built a service.', evidence: 'Built a service.' }] };
  const attached = { ...base, id: 'draft-attached', hasCoverLetter: false };
  const saved = { ...base, id: 'draft-saved', reviewedAt: null, hasCoverLetter: true };
  const application = { id: 'application-synthetic', jobId: base.jobId, resumeVersionId: base.resumeVersionId, status: 'saved', nextAction: null, createdAt: timestamp, updatedAt: timestamp, events: [], match: null, job: { title: 'Engineer', company: 'Example', description: 'Build services.' }, resume: { label: 'Synthetic CV', version: 1 }, tailoredCv: { draftId: attached.id, revision: 'original', reviewedAt: timestamp, text: 'Original snapshot.' } };
  await page.route('**/api/v1/applications/application-synthetic', route => route.fulfill({ json: application }));
  await page.route('**/api/v1/tailored-cvs**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/cover-letter')) return route.fulfill({ json: { text: url.pathname.includes(saved.id) ? 'Saved synthetic letter.' : null } });
    return route.fulfill({ json: url.searchParams.has('jobId') ? { data: [attached, saved] } : url.pathname.endsWith(saved.id) ? saved : attached });
  });
  await page.goto('/#/applications/application-synthetic/cover-letter');
  const editor = page.getByRole('region', { name: 'Cover letter editor' });
  await expect(editor.getByLabel('Cover letter draft')).toHaveValue('Saved synthetic letter.');
  await expect(editor.getByText('Review the tailored CV and save a job description before generating a new cover letter.')).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Generate cover letter' })).toHaveCount(0);
  await editor.getByLabel('Cover letter draft').fill('Unsaved edit.');
  page.once('dialog', dialog => dialog.dismiss());
  await editor.getByRole('button', { name: 'Choose another tailored CV' }).click();
  await expect(editor.getByLabel('Cover letter draft')).toHaveValue('Unsaved edit.');
  page.once('dialog', dialog => dialog.accept());
  await editor.getByRole('button', { name: 'Choose another tailored CV' }).click();
  await page.getByLabel('Tailored CV').selectOption(attached.id);
  await page.getByRole('button', { name: 'Use this tailored CV' }).click();
  await expect(editor.getByRole('button', { name: 'Write a cover letter' })).toBeVisible();
});


test('ignores a previous job’s delayed tailored drafts', async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const { promise: started, resolve: markStarted } = Promise.withResolvers<void>();
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [{ id: 'job-1', title: 'First', company: 'Example' }, { id: 'job-2', title: 'Second', company: 'Example' }] } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [{ id: 'resume-1', label: 'Synthetic CV' }], page: { nextCursor: null } } }));
  await page.route('**/api/v1/resumes/resume-1/versions', route => route.fulfill({ json: { data: [{ id: 'version-1', version: 1 }] } }));
  await page.route('**/api/v1/tailored-cvs?**', async route => {
    if (new URL(route.request().url()).searchParams.get('jobId') === 'job-1') {
      markStarted();
      await promise;
      await route.fulfill({ json: { data: [{ id: 'stale', resumeVersionId: 'version-1', revision: 'r1', reviewedAt: null, createdAt: '2026-01-01T00:00:00.000Z' }] } }).catch(() => {});
    } else {
      await route.fulfill({ json: { data: [] } });
    }
  });
  await page.goto('/#/applications/new');
  await page.getByLabel('Saved job').selectOption('job-1');
  await started;
  await expect(page.getByRole('status').filter({ hasText: 'Loading tailored CVs' })).toBeVisible();
  await page.getByLabel('Saved job').selectOption('job-2');
  await expect(page.getByText('No saved tailored CVs available for this job.')).toBeVisible();
  resolve();
  await expect(page.locator('option[value="draft:stale"]')).toHaveCount(0);
});

test('shows loading, recovers from errors, and handles missing prerequisites', async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  let attempts = 0;
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/applications', async route => {
    if (++attempts === 1) { await promise; return route.fulfill({ status: 503, json: { detail: 'Service unavailable.' } }); }
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto('/#/applications');
  await expect(page.getByRole('status').filter({ hasText: 'Loading applications' })).toBeVisible();
  resolve();
  await expect(page.getByRole('alert').filter({ hasText: 'Service unavailable.' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('No applications yet. Create one from a saved job.')).toBeVisible();
  await page.getByRole('link', { name: 'New application' }).click();
  await expect(page.getByText('No saved jobs yet.', { exact: false })).toBeVisible();
  await expect(page.getByText('No CV versions available.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create application' })).toBeDisabled();
});

test('sets, edits and clears an explicit next action', async ({ page }) => {
  let nextAction: { text: string; dueAt: string | null } | null = null;
  const mutations: unknown[] = [];
  const application = { id: 'app-1', jobId: 'job-1', resumeVersionId: 'version-1', status: 'saved', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', job: { title: 'Engineer', company: 'Example', description: 'Build systems.' }, resume: { label: 'CV', version: 1 }, events: [] };
  await page.route('**/api/v1/applications/app-1', async route => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON() as { nextAction: typeof nextAction };
      mutations.push(body);
      nextAction = body.nextAction;
    }
    return route.fulfill({ json: { ...application, nextAction } });
  });
  await page.goto('/#/applications/app-1');
  await page.getByRole('button', { name: 'Prepare for interview', exact: true }).click();
  await expect(page.getByLabel('Next action')).toHaveValue('Prepare for interview');
  await page.getByLabel('Next action').fill('Follow up');
  await page.getByRole('button', { name: 'Tomorrow', exact: true }).click();
  const tomorrowAtNine = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    date.setHours(9, 0, 0, 0);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T09:00`;
  });
  await expect(page.getByLabel('Due date and time (optional)')).toHaveValue(tomorrowAtNine);
  await page.getByLabel('Due date and time (optional)').fill('2026-01-02T12:30');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => mutations.length).toBe(1);
  await expect(page.getByLabel('Next action')).toHaveValue('Follow up');
  await page.reload();
  await expect(page.getByLabel('Due date and time (optional)')).toHaveValue('2026-01-02T12:30');
  await page.getByLabel('Next action').fill('Prepare questions');
  await page.getByLabel('Due date and time (optional)').fill('');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => mutations.length).toBe(2);
  await expect(page.getByLabel('Next action')).toHaveValue('Prepare questions');
  await page.getByRole('button', { name: 'Clear next action' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => mutations.length).toBe(3);
  await expect(page.getByLabel('Next action')).toHaveValue('');
  await page.reload();
  await expect(page.getByLabel('Next action')).toHaveValue('');
  expect(mutations).toEqual([
    { nextAction: { text: 'Follow up', dueAt: new Date('2026-01-02T12:30').toISOString() } },
    { nextAction: { text: 'Prepare questions', dueAt: null } },
    { nextAction: null },
  ]);
});

test('selects a different reviewed CV for application CV Match and returns to the application', async ({ page }) => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const application = {
    id: 'application-match', jobId: 'job-match', resumeVersionId: 'version-source', status: 'saved', nextAction: null,
    createdAt: timestamp, updatedAt: timestamp, events: [], match: null,
    job: { title: 'Engineer', company: 'Example', description: 'Requires TypeScript services' },
    resume: { label: 'Synthetic source CV', version: 1 },
    tailoredCv: { draftId: 'draft-match', revision: 'revision-match', reviewedAt: timestamp, text: 'Different attached tailored CV.' },
  };
  const version = { id: 'version-source', resumeId: 'resume-source', version: 1, extractionStatus: 'ready', reviewStatus: 'reviewed', document: { filename: 'source.pdf' }, content: { source: 'owner_edit', editedText: 'Built TypeScript services' } };
  const otherVersion = { ...version, id: 'version-other', version: 2, document: { filename: 'other.pdf' } };
  const alternate = { ...version, id: 'version-alternate', resumeId: 'resume-alternate', document: { filename: 'alternate.pdf' }, content: { source: 'owner_edit', editedText: 'Built TypeScript services in another role' } };
  const criteria = [{ requirement: 'TypeScript services', status: 'supported', evidence: 'Built TypeScript services' }];
  const saved = { id: 'match-source', jobId: application.jobId, resumeId: version.resumeId, resumeVersionId: version.id, jobTitle: 'Engineer', jobCompany: 'Example', resumeLabel: 'Synthetic source CV', resumeVersion: 1, model: 'test-model', status: 'completed', score: 75, result: { criteria }, failureCode: null, createdAt: timestamp, completedAt: timestamp, failedAt: null };
  const unrelated = { ...saved, id: 'match-other', resumeVersionId: otherVersion.id, resumeVersion: 2, score: 25 };
  let task = { ...saved, id: 'match-new', resumeId: alternate.resumeId, resumeVersionId: alternate.id, resumeLabel: 'Alternate CV', status: 'pending', score: null as number | null, result: null as { criteria: typeof criteria } | null };
  let providerCalls = 0;
  let created = false;
  await page.addInitScript(() => localStorage.setItem('lokr.ai.openai.api-key', 'synthetic-key'));
  await page.route('**/api/v1/applications/application-match', route => route.fulfill({ json: application }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [{ id: version.resumeId, label: 'Synthetic source CV' }, { id: alternate.resumeId, label: 'Alternate CV' }], page: { nextCursor: null } } }));
  await page.route('**/api/v1/resumes/resume-source/versions**', route => route.fulfill({ json: route.request().url().endsWith('/versions') ? { data: [version, otherVersion] } : version }));
  await page.route('**/api/v1/resumes/resume-alternate/versions**', route => route.fulfill({ json: route.request().url().endsWith('/versions') ? { data: [alternate] } : alternate }));
  await page.route('**/api/v1/ai-connections', route => route.fulfill({ json: { data: [{ model: 'test-model', isDefault: true }] } }));
  await page.route('**/api/v1/ai-match-tasks**', route => {
    const request = route.request();
    if (request.method() === 'POST') {
      expect(request.postDataJSON()).toEqual({ jobId: application.jobId, resumeId: alternate.resumeId, resumeVersionId: alternate.id, model: 'test-model', consent: true });
      created = true;
      return route.fulfill({ status: 201, json: task });
    }
    if (request.method() === 'PATCH') {
      expect(request.postDataJSON()).toEqual({ result: { criteria } });
      task = { ...task, status: 'completed', score: 100, result: { criteria } };
      return route.fulfill({ json: task });
    }
    return route.fulfill({ json: { data: created ? [task, saved, unrelated] : [saved, unrelated] } });
  });
  await page.route('https://api.openai.com/v1/chat/completions', route => {
    providerCalls++;
    const body = JSON.stringify(route.request().postDataJSON());
    expect(body).toContain('Built TypeScript services in another role');
    expect(body).not.toContain('Different attached tailored CV.');
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ criteria }) } }] } });
  });
  await page.goto('/#/applications/application-match');
  await expect(page.getByRole('region', { name: 'Application details' })).toBeVisible();
  await page.screenshot({ path: 'test-results/application-cv-match-detail-synthetic.png', fullPage: true });
  await page.getByRole('link', { name: 'CV Match analysis', exact: true }).click();
  await expect(page).toHaveURL(/\/applications\/application-match\/cv-match$/);
  await expect(page.getByRole('heading', { name: 'CV Match analysis', level: 1 })).toBeVisible();
  await expect(page.getByText(/Choosing another CV does not change/)).toBeVisible();
  const history = page.getByRole('region', { name: 'Match history' });
  await expect(history).toContainText('75%');
  await expect(history).toContainText('25%');
  await history.getByText('Match details').first().click();
  await expect(history.getByText('Built TypeScript services', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /tailoring focus/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Prepare match' }).click();
  await expect(page.getByRole('combobox', { name: 'Source CV' })).toHaveValue(version.resumeId);
  await expect(page.getByRole('combobox', { name: 'Reviewed version' })).toHaveValue(version.id);
  await expect(page.getByRole('combobox', { name: 'Source CV' })).toBeEnabled();
  await expect(page.getByRole('combobox', { name: 'Reviewed version' })).toBeEnabled();
  await page.getByLabel(/I consent/).check();
  await page.getByRole('combobox', { name: 'Reviewed version' }).selectOption(otherVersion.id);
  await expect(page.getByLabel(/I consent/)).not.toBeChecked();
  await page.getByLabel(/I consent/).check();
  await page.getByRole('combobox', { name: 'Source CV' }).selectOption(alternate.resumeId);
  await expect(page.getByLabel(/I consent/)).not.toBeChecked();
  await page.getByRole('combobox', { name: 'Reviewed version' }).selectOption(alternate.id);
  await expect(page.getByRole('button', { name: 'Send and analyze' })).toBeDisabled();
  expect(providerCalls).toBe(0);
  expect(created).toBe(false);
  await page.getByLabel(/I consent/).check();
  await page.getByRole('button', { name: 'Send and analyze' }).click();
  await expect(page.getByRole('region', { name: 'Match result' })).toContainText('100%');
  await expect(history).toContainText('100%');
  await expect(history).toContainText('Alternate CV');
  await expect(page.getByRole('button', { name: /tailoring focus/i })).toHaveCount(0);
  expect(providerCalls).toBe(1);
  await page.screenshot({ path: 'test-results/application-cv-match-analysis-synthetic.png', fullPage: true });
  await page.getByRole('link', { name: 'Back to application' }).click();
  await expect(page).toHaveURL(/\/applications\/application-match$/);
  await expect(page.getByRole('heading', { name: 'Application detail' })).toBeVisible();
});

for (const state of ['missing', 'unreviewed'] as const) test(`application CV Match permits another reviewed CV when the source is ${state}`, async ({ page }) => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const application = { id: 'application-unavailable', jobId: 'job-match', resumeVersionId: 'version-source', status: 'saved', nextAction: null, createdAt: timestamp, updatedAt: timestamp, events: [], match: null, job: { title: 'Engineer', company: 'Example', description: 'Requires TypeScript services' }, resume: { label: 'Synthetic source CV', version: 1 }, tailoredCv: null };
  const version = { id: 'version-source', resumeId: 'resume-source', version: 1, extractionStatus: 'ready', reviewStatus: 'unreviewed', document: { filename: 'source.pdf' }, content: { source: 'owner_edit', editedText: 'Built TypeScript services' } };
  const alternate = { ...version, id: 'version-alternate', resumeId: 'resume-alternate', reviewStatus: 'reviewed' };
  let providerCalls = 0;
  let taskCalls = 0;
  await page.addInitScript(() => localStorage.setItem('lokr.ai.openai.api-key', 'synthetic-key'));
  await page.route('**/api/v1/applications/application-unavailable', route => route.fulfill({ json: application }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [...(state === 'missing' ? [] : [{ id: version.resumeId, label: 'Synthetic source CV' }]), { id: alternate.resumeId, label: 'Alternate CV' }], page: { nextCursor: null } } }));
  await page.route('**/api/v1/resumes/resume-source/versions**', route => route.fulfill({ json: route.request().url().endsWith('/versions') ? { data: [version] } : version }));
  await page.route('**/api/v1/resumes/resume-alternate/versions**', route => route.fulfill({ json: route.request().url().endsWith('/versions') ? { data: [alternate] } : alternate }));
  await page.route('**/api/v1/ai-connections', route => route.fulfill({ json: { data: [{ model: 'test-model', isDefault: true }] } }));
  await page.route('**/api/v1/ai-match-tasks**', route => {
    if (route.request().method() !== 'GET') taskCalls++;
    return route.fulfill({ json: { data: [] } });
  });
  await page.route('https://api.openai.com/v1/chat/completions', route => { providerCalls++; return route.abort(); });
  await page.goto('/#/applications/application-unavailable');
  await page.getByRole('link', { name: 'CV Match analysis', exact: true }).click();
  await page.getByRole('button', { name: 'Prepare match' }).click();
  await page.getByRole('combobox', { name: 'Source CV' }).selectOption(alternate.resumeId);
  await page.getByRole('combobox', { name: 'Reviewed version' }).selectOption(alternate.id);
  await expect(page.getByRole('button', { name: 'Send and analyze' })).toBeDisabled();
  expect(taskCalls).toBe(0);
  expect(providerCalls).toBe(0);
});
