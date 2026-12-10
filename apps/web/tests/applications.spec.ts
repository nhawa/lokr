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
  await page.route('**/api/v1/tailored-cvs?**', route => route.fulfill({ json: { data: [] } }));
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

test('selects a saved tailored CV for the selected job and records its snapshot', async ({ page }) => {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const jobs = [{ id: 'job-1', title: 'Engineer', company: 'Example' }, { id: 'job-2', title: 'Designer', company: 'Example' }];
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
  await page.getByText('View saved tailored CV').click();
  await expect(page.getByText('Synthetic tailored CV', { exact: false })).toBeVisible();
  await expect(page.getByText('Interview Preparation uses the source CV version, not this tailored CV snapshot.')).toBeVisible();
  await page.reload();
  await page.getByText('View saved tailored CV').click();
  await expect(page.getByText('Synthetic tailored CV', { exact: false })).toBeVisible();
  await page.getByRole('link', { name: 'Back to applications' }).click();
  await expect(page.getByRole('link', { name: /Designer/ })).toContainText('Tailored CV');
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
