import { expect, test } from '@playwright/test';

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
  await page.getByLabel('Job description', { exact: true }).fill('Build systems');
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
