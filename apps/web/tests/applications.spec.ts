import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
});

test('creates from a saved job, updates status and note, and reloads history', async ({ page }) => {
  const job = { id: 'job-1', title: 'Engineer', company: 'Example Co', description: 'Build things', sourceUrl: '' };
  const resume = { id: 'resume-1', label: 'Engineering CV' };
  const version = { id: 'version-1', resumeId: resume.id, version: 2, createdAt: '2026-01-01T00:00:00.000Z' };
  const timestamp = '2026-01-01T00:00:00.000Z';
  let application: { id: string; jobId: string; resumeVersionId: string; status: string; createdAt: string; updatedAt: string; job: { title: string; company: string }; resume: { label: string; version: number } } | null = null;
  const events: object[] = [];
  const mutations: object[] = [];
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [job] } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [resume], page: { nextCursor: null } } }));
  await page.route('**/api/v1/resumes/resume-1/versions', route => route.fulfill({ json: { data: [version] } }));
  await page.route('**/api/v1/applications**', async route => {
    const req = route.request();
    if (req.method() === 'POST') {
      mutations.push(req.postDataJSON());
      application = { id: 'application-1', jobId: job.id, resumeVersionId: version.id, status: 'saved', createdAt: timestamp, updatedAt: timestamp, job: { title: job.title, company: job.company }, resume: { label: resume.label, version: version.version } };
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
  await expect(page.getByText('Current status: Saved')).toBeVisible();
  await page.getByRole('combobox', { name: 'Status' }).selectOption('interview');
  await page.getByLabel('Add note').fill('Interview scheduled');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved → Interview')).toBeVisible();
  await expect(page.getByText('Interview scheduled')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Current status: Interview')).toBeVisible();
  await expect(page.getByText('Interview scheduled')).toBeVisible();
  await page.getByRole('link', { name: 'Back to applications' }).click();
  await expect(page.getByRole('link', { name: /Engineer/ })).toContainText('Interview');
  expect(mutations).toEqual([{ jobId: job.id, resumeVersionId: version.id }, { status: 'interview', note: 'Interview scheduled' }]);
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
  const application = { id: 'app-1', jobId: 'job-1', resumeVersionId: 'version-1', status: 'saved', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', job: { title: 'Engineer', company: 'Example' }, resume: { label: 'CV', version: 1 }, events: [] };
  await page.route('**/api/v1/applications/app-1', async route => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON() as { nextAction: typeof nextAction };
      mutations.push(body);
      nextAction = body.nextAction;
    }
    return route.fulfill({ json: { ...application, nextAction } });
  });
  await page.goto('/#/applications/app-1');
  await page.getByLabel('Next action').fill('Follow up');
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
