import { expect, test } from '@playwright/test';

import { seedActiveAPIConnection } from './helpers/ai-connections';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
});

test('creates, edits, reloads and archives a saved job independently of applications', async ({ page }) => {
  type Job = { id: string; title: string; company: string; description: string; sourceUrl: string };
  let jobs: Job[] = [];
  const mutations: string[] = [];
  await page.route('**/api/v1/jobs**', async route => {
    const request = route.request();
    const method = request.method();
    if (method === 'GET') return route.fulfill({ json: { data: jobs } });
    mutations.push(method);
    if (method === 'DELETE') { jobs = []; return route.fulfill({ status: 204 }); }
    const input = request.postDataJSON() as Omit<Job, 'id'>;
    jobs = [{ id: 'job-1', ...input }];
    return route.fulfill({ status: method === 'POST' ? 201 : 200, json: jobs[0] });
  });
  await page.goto('/#/jobs');
  await expect(page.getByText('No saved jobs yet. Add a job to get started.')).toBeVisible();
  await page.getByRole('link', { name: 'Add job' }).click();
  await page.getByLabel('Role', { exact: true }).fill('Engineer');
  await page.getByLabel('Company', { exact: true }).fill('Example Co');
  await page.getByRole('textbox', { name: /^Job description/ }).fill('Build systems');
  await page.getByLabel('Job URL').fill('https://example.com/job');
  await page.getByRole('button', { name: 'Save job' }).click();
  await page.getByRole('link', { name: /Engineer/ }).click();
  await expect(page.getByRole('link', { name: 'Open job posting' })).toHaveAttribute('href', 'https://example.com/job');
  await page.getByRole('button', { name: 'Edit job' }).click();
  await page.getByLabel('Role', { exact: true }).fill('Senior Engineer');
  await page.getByLabel('Company', { exact: true }).fill('Another Co');
  await page.getByRole('dialog').getByRole('textbox', { name: 'Job description' }).fill('Lead systems');
  await page.getByLabel('Job URL').fill('https://example.com/updated');
  await page.getByRole('button', { name: 'Save job' }).click();
  await expect(page.getByText('Senior Engineer · Another Co')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Lead systems')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open job posting' })).toHaveAttribute('href', 'https://example.com/updated');
  await expect(page.getByText(/Application stage/)).toHaveCount(0);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Archive job' }).click();
  await expect(page.getByText('No saved jobs yet. Add a job to get started.')).toBeVisible();
  expect(mutations).toEqual(['POST', 'PATCH', 'DELETE']);
});

test('preserves pasted job-description structure and exact copy-paste text', async ({ page }) => {
  type Job = { id: string; title: string; company: string; description: string; sourceUrl: string };
  let jobs: Job[] = [];
  await page.route('**/api/v1/jobs**', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: jobs } });
    jobs = [{ id: 'job-paste', ...route.request().postDataJSON() as Omit<Job, 'id'> }];
    return route.fulfill({ status: 201, json: jobs[0] });
  });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/#/jobs/new');
  await page.getByLabel('Role', { exact: true }).fill('Engineer');
  await page.getByLabel('Company', { exact: true }).fill('Example');
  const description = page.getByRole('textbox', { name: /^Job description/ });
  await description.evaluate((element: HTMLTextAreaElement) => {
    const clipboard = new DataTransfer();
    clipboard.setData('text/html', '<div>About us</div><p>First paragraph &amp; details</p><ul><li>One requirement</li><li>Two requirement</li></ul><script>alert(1)</script>');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
  });
  const expected = ['About us', '', 'First paragraph & details', '', '• One requirement', '• Two requirement'].join('\n');
  await expect(description).toHaveValue(expected);
  await description.press('Control+A');
  await description.press('Control+C');
  await description.press('Control+A');
  await description.press('Control+V');
  await expect(description).toHaveValue(expected);
  await page.getByRole('button', { name: 'Save job' }).click();
  await expect.poll(() => jobs[0]?.description).toBe(expected);
  await page.getByRole('link', { name: /Engineer/ }).click();
  const renderedDescription = page.getByRole('region', { name: 'Job description' });
  await expect(renderedDescription).toContainText('First paragraph & details');
  await expect(renderedDescription).toContainText('• One requirement');
  await expect(renderedDescription).not.toContainText('alert(1)');
  await page.screenshot({ path: 'test-results/job-description-synthetic.png' });
});

test('fetches job details without overwriting edits or saving automatically', async ({ page }, testInfo) => {
  const { promise: pending, resolve: release } = Promise.withResolvers<void>();
  let requests = 0;
  let saves = 0;
  await page.route('**/api/v1/jobs', route => {
    if (route.request().method() === 'POST') saves++;
    return route.fulfill({ json: { data: [] } });
  });
  await page.route('**/api/v1/jobs/import', async route => {
    requests++;
    expect(route.request().postDataJSON()).toEqual({ url: 'https://example.com/job' });
    if (requests === 1) {
      await pending;
      return route.fulfill({ json: { data: { title: 'Imported role', company: 'Imported company', description: 'Build useful systems' } } });
    }
    if (requests === 2) return route.fulfill({ json: { data: { title: 'Latest imported role', company: 'Latest imported company', description: 'Latest imported description' } } });
    return route.fulfill({ status: 422, json: { detail: 'Could not fetch this posting.' } });
  });
  await page.goto('/#/jobs');
  await page.getByRole('link', { name: 'Add job' }).click();
  await page.getByLabel('Job URL').fill('https://example.com/job');
  await page.getByLabel('Role', { exact: true }).fill('My role');
  await page.getByRole('button', { name: 'Fetch job details' }).click();
  await expect(page.getByRole('button', { name: 'Fetching job details…' })).toBeDisabled();
  await page.getByLabel('Company', { exact: true }).fill('My company');
  release();
  await expect(page.getByRole('status').filter({ hasText: 'Details fetched' })).toBeVisible();
  await expect(page.getByLabel('Role', { exact: true })).toHaveValue('My role');
  await expect(page.getByLabel('Company', { exact: true })).toHaveValue('My company');
  await expect(page.getByRole('textbox', { name: 'Job description' })).toHaveValue('Build useful systems');
  expect(saves).toBe(0);
  await page.getByRole('button', { name: 'Fetch job details' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Latest details fetched' })).toBeVisible();
  await expect(page.getByLabel('Role', { exact: true })).toHaveValue('My role');
  await expect(page.getByLabel('Company', { exact: true })).toHaveValue('My company');
  await expect(page.getByRole('textbox', { name: 'Job description' })).toHaveValue('Latest imported description');
  expect(saves).toBe(0);
  await page.screenshot({ path: testInfo.outputPath('job-import.png') });
  await page.getByRole('button', { name: 'Fetch job details' }).click();
  await expect(page.getByRole('alert')).toContainText('Could not fetch this posting.');
  await expect(page.getByLabel('Role', { exact: true })).toHaveValue('My role');
  expect(saves).toBe(0);
});

test('updates each unedited field from the latest successful fetch', async ({ page }) => {
  const results = [
    { title: 'First role', company: 'First company', description: 'First description' },
    { title: 'Latest role', company: 'Latest company', description: 'Latest description' },
  ];
  let requests = 0;
  let saves = 0;
  await page.route('**/api/v1/jobs', route => {
    if (route.request().method() === 'POST') saves++;
    return route.fulfill({ json: { data: [] } });
  });
  await page.route('**/api/v1/jobs/import', route => route.fulfill({ json: { data: results[requests++] } }));
  await page.goto('/#/jobs');
  await page.getByRole('link', { name: 'Add job' }).click();
  await page.getByLabel('Job URL').fill('https://example.com/job');
  await page.getByRole('button', { name: 'Fetch job details' }).click();
  await expect(page.getByLabel('Role', { exact: true })).toHaveValue('First role');
  await expect(page.getByLabel('Company', { exact: true })).toHaveValue('First company');
  await expect(page.getByRole('textbox', { name: 'Job description' })).toHaveValue('First description');
  await page.getByRole('button', { name: 'Fetch job details' }).click();
  await expect(page.getByLabel('Role', { exact: true })).toHaveValue('Latest role');
  await expect(page.getByLabel('Company', { exact: true })).toHaveValue('Latest company');
  await expect(page.getByRole('textbox', { name: 'Job description' })).toHaveValue('Latest description');
  expect(saves).toBe(0);
});

test('shows loading and recovers from a jobs API error', async ({ page }) => {
  const { promise: pending, resolve: release } = Promise.withResolvers<void>();
  let attempts = 0;
  await page.route('**/api/v1/jobs', async route => {
    attempts++;
    if (attempts === 1) { await pending; return route.fulfill({ status: 503, json: { detail: 'Service unavailable.' } }); }
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto('/#/jobs');
  await expect(page.getByRole('status').filter({ hasText: 'Loading jobs' })).toBeVisible();
  release();
  await expect(page.getByRole('alert').filter({ hasText: 'Service unavailable.' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('No saved jobs yet. Add a job to get started.')).toBeVisible();
});

test('shows saved match evidence and deletes it from history', async ({ page }) => {
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [{ id: 'job_12345678', title: 'Engineer', company: 'Example', description: 'TypeScript', sourceUrl: '' }] } }));
  let present = true;
  await page.route('**/api/v1/ai-match-tasks**', async route => {
    if (route.request().method() === 'DELETE') { present = false; return route.fulfill({ status: 204 }); }
    return route.fulfill({ json: { data: present ? [{
      id: 'task_12345678', jobId: 'job_12345678', resumeId: 'resume_12345678', resumeVersionId: 'version_12345678',
      jobTitle: 'Engineer', jobCompany: 'Example', resumeLabel: 'Synthetic CV', resumeVersion: 1,
      model: 'test-model', status: 'completed', score: 100,
      result: { criteria: [{ requirement: 'TypeScript', status: 'supported', evidence: 'TypeScript services' }] },
      failureCode: null, createdAt: '2026-01-01T00:00:00Z', completedAt: '2026-01-01T00:00:00Z', failedAt: null,
    }] : [] } });
  });
  await page.goto('/#/jobs/job_12345678');
  const history = page.getByRole('region', { name: 'Match history' });
  await expect(history.getByText(/Synthetic CV/)).toBeVisible();
  await history.getByText('Match details').click();
  await expect(history.getByText(/TypeScript services/)).toBeVisible();
  await history.getByRole('button', { name: 'Delete match' }).click();
  await expect(history.getByText('No saved matches for this job.')).toBeVisible();
  await page.reload();
  await expect(history.getByText('No saved matches for this job.')).toBeVisible();
});

test('saves a consented browser-direct match and reloads its result', async ({ page }) => {
  await seedActiveAPIConnection(page, { provider: 'openai', model: 'test-model', apiKey: 'synthetic-key' });
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [{ id: 'job_12345678', title: 'Engineer', company: 'Example', description: 'Requires TypeScript', sourceUrl: '' }] } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [{ id: 'resume_12345678', label: 'Synthetic CV' }], page: { nextCursor: null } } }));
  const version = { id: 'version_12345678', version: 1, extractionStatus: 'ready', reviewStatus: 'reviewed', document: { filename: 'synthetic.pdf' }, content: { source: 'owner_edit', editedText: 'Built TypeScript services' } };
  await page.route('**/api/v1/resumes/resume_12345678/versions**', route => route.fulfill({ json: route.request().url().endsWith('/versions') ? { data: [version] } : version }));
  const criteria = [{ requirement: 'TypeScript', status: 'supported', evidence: 'TypeScript services' }, { requirement: 'Requires', status: 'supported', evidence: 'An invented achievement' }];
  const accepted = [criteria[0], { requirement: 'Requires', status: 'unclear', evidence: '', evidenceIssue: 'unverified_provider_quote' }];
  await page.route('https://api.openai.com/v1/chat/completions', route => route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ criteria }) } }] } }));
  let task = { id: 'task_12345678', jobId: 'job_12345678', resumeId: 'resume_12345678', resumeVersionId: 'version_12345678', jobTitle: 'Engineer', jobCompany: 'Example', resumeLabel: 'Synthetic CV', resumeVersion: 1, model: 'test-model', status: 'pending', score: null as number | null, result: null as { criteria: typeof accepted } | null, failureCode: null, createdAt: '2026-01-01T00:00:00Z', completedAt: null, failedAt: null };
  let created = false;
  await page.route('**/api/v1/ai-match-tasks**', async route => {
    const request = route.request();
    if (request.method() === 'POST') {
      expect(request.postDataJSON()).toEqual({ jobId: 'job_12345678', resumeId: 'resume_12345678', resumeVersionId: 'version_12345678', model: 'test-model', consent: true });
      created = true;
      return route.fulfill({ status:  201, json: task });
    }
    if (request.method() === 'PATCH') {
      expect(request.postDataJSON()).toEqual({ result: { criteria: accepted } });
      task = { ...task, status: 'completed', score: 100, result: { criteria: accepted } };
      return route.fulfill({ json: task });
    }
    return route.fulfill({ json: { data: created ? [task] : [] } });
  });
  await page.goto('/#/jobs/job_12345678');
  await page.getByRole('button', { name: 'Prepare match' }).click();
  await page.getByRole('combobox', { name: 'CV' }).selectOption('resume_12345678');
  await page.getByRole('combobox', { name: 'Reviewed version' }).selectOption('version_12345678');
  const match = page.getByRole('region', { name: 'CV match' });
  await expect(match.getByText('Data sharing')).toBeVisible();
  await match.screenshot({ path: 'test-results/cv-match-form-desktop-synthetic.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await match.screenshot({ path: 'test-results/cv-match-form-mobile-synthetic.png' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel(/I consent/).focus();
  await page.keyboard.press('Space');
  await expect(page.getByLabel(/I consent/)).toBeChecked();
  await page.keyboard.press('Space');
  await page.getByLabel(/I consent/).check();
  await page.getByRole('button', { name: 'Send and analyze' }).click();
  await expect(page.getByRole('region', { name: 'Match result' })).toContainText('100%');
  await expect(page.getByRole('region', { name: 'Match result' })).toContainText('1 of 2 criteria included in the score');
  await expect(page.getByRole('region', { name: 'Match result' })).toContainText('could not be verified against the CV');
  await expect(page.getByRole('region', { name: 'Match result' }).getByText('An invented achievement')).toBeHidden();
  await page.getByRole('region', { name: 'Match result' }).getByText('Inspect the AI quote').click();
  await expect(page.getByRole('region', { name: 'Match result' })).toContainText('Unverified AI quote: An invented achievement');
  await expect(page.getByRole('region', { name: 'Match result' })).toContainText('it is not saved');
  await page.getByRole('region', { name: 'Match result' }).screenshot({ path: 'test-results/cv-match-unverified-synthetic.png' });
  await page.reload();
  await expect(page.getByRole('region', { name: 'Match history' })).toContainText('100%');
  await page.getByRole('region', { name: 'Match history' }).getByText('Match details').click();
  await expect(page.getByRole('region', { name: 'Match history' })).toContainText('could not be verified against the CV');
  await expect(page.getByRole('region', { name: 'Match history' })).toContainText('The AI quote was not saved');
  await expect(page.getByRole('region', { name: 'Match history' })).not.toContainText('An invented achievement');
});

test('explains an invalid provider job quote without exposing the response', async ({ page }) => {
  await seedActiveAPIConnection(page, { provider: 'openai', model: 'test-model', apiKey: 'synthetic-key' });
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [{ id: 'job_12345678', title: 'Engineer', company: 'Example', description: 'Requires TypeScript', sourceUrl: '' }] } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [{ id: 'resume_12345678', label: 'Synthetic CV' }], page: { nextCursor: null } } }));
  const version = { id: 'version_12345678', version: 1, extractionStatus: 'ready', reviewStatus: 'reviewed', document: { filename: 'synthetic.pdf' }, content: { source: 'owner_edit', editedText: 'Built TypeScript services' } };
  await page.route('**/api/v1/resumes/resume_12345678/versions**', route => route.fulfill({ json: route.request().url().endsWith('/versions') ? { data: [version] } : version }));
  await page.route('**/api/v1/tailored-cvs**', route => route.fulfill({ json: { data: [] } }));
  await page.route('https://api.openai.com/v1/chat/completions', route => route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ criteria: [{ requirement: 'private fabricated requirement', status: 'supported', evidence: 'TypeScript' }] }) } }] } }));
  const task = { id: 'task_12345678', jobId: 'job_12345678', resumeId: 'resume_12345678', resumeVersionId: 'version_12345678', jobTitle: 'Engineer', jobCompany: 'Example', resumeLabel: 'Synthetic CV', resumeVersion: 1, model: 'test-model', status: 'pending', score: null, result: null, failureCode: null, createdAt: '2026-01-01T00:00:00Z', completedAt: null, failedAt: null };
  await page.route('**/api/v1/ai-match-tasks**', route => {
    if (route.request().method() === 'POST') return route.fulfill({ status: 201, json: task });
    if (route.request().method() === 'PATCH') {
      expect(route.request().postDataJSON()).toEqual({ failureCode: 'invalid_response', diagnostic: 'job_quote_mismatch' });
      return route.fulfill({ json: { ...task, status: 'failed', failureCode: 'invalid_response' } });
    }
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto('/#/jobs/job_12345678');
  await page.getByRole('button', { name: 'Prepare match' }).click();
  await page.getByRole('combobox', { name: 'CV' }).selectOption('resume_12345678');
  await page.getByRole('combobox', { name: 'Reviewed version' }).selectOption('version_12345678');
  await page.getByLabel(/I consent/).check();
  await page.getByRole('button', { name: 'Send and analyze' }).click();
  const alert = page.getByRole('alert').filter({ hasText: 'No result was accepted' });
  await expect(alert).toContainText('not an exact quote from the saved job description');
  await expect(alert).toContainText('job_quote_mismatch');
  await expect(alert).not.toContainText('private fabricated requirement');
  await alert.screenshot({ path: 'test-results/cv-match-error-synthetic.png' });
});
