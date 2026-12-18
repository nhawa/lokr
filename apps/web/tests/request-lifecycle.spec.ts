import { expect, test, type Page } from '@playwright/test';

const timestamp = '2026-01-01T00:00:00.000Z';
const job = { id: 'job-synthetic', title: 'Engineer', company: 'Example', description: 'Build services.', sourceUrl: '', archived: false };
const version = {
  id: 'version-synthetic', resumeId: 'resume-synthetic', version: 1,
  document: { filename: 'synthetic.pdf', mimeType: 'application/pdf', byteSize: 9, checksum: `sha256:${'a'.repeat(64)}`, uploadedAt: timestamp },
  extractionStatus: 'ready', reviewStatus: 'reviewed', extractionFailureCategory: null,
  content: { parsedText: 'Synthetic experience.', editedText: null, source: 'parsed', revision: 'revision-synthetic', reviewedAt: timestamp },
  createdAt: timestamp, updatedAt: timestamp,
};

async function mockApi(page: Page, pending = false) {
  const calls = new Map<string, number>();
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    calls.set(path, (calls.get(path) ?? 0) + 1);
    if (path === '/api/auth/status') return route.fulfill({ json: { initialized: true, authenticated: true } });
    if (path === '/api/v1/resumes') return route.fulfill({ json: { data: [{ id: version.resumeId, label: 'Synthetic CV', createdAt: timestamp, updatedAt: timestamp }], page: { nextCursor: null } } });
    if (path === `/api/v1/resumes/${version.resumeId}/versions`) return route.fulfill({ json: { data: [pending ? { ...version, extractionStatus: 'processing', content: null } : version] } });
    if (path === `/api/v1/resumes/${version.resumeId}/versions/${version.id}`) return route.fulfill({ json: pending && calls.get(path) === 1 ? { ...version, extractionStatus: 'processing', content: null } : version });
    if (path.endsWith('/cv-enrichment-artifacts')) return route.fulfill({ json: [] });
    if (path === '/api/v1/jobs') return route.fulfill({ json: { data: [job] } });
    if (path === '/api/v1/dashboard') return route.fulfill({ json: { activity: [], tasks: [] } });
    if (path === '/api/v1/codex') return route.fulfill({ json: { state: 'unavailable', message: 'Runner unavailable.' } });
    if (path === '/api/v1/tailored-cvs/studio') return route.fulfill({ json: { data: [job] } });
    if (path === '/api/v1/applications/application-synthetic') return route.fulfill({ json: { id: 'application-synthetic', jobId: job.id, resumeVersionId: version.id, status: 'saved', nextAction: null, createdAt: timestamp, updatedAt: timestamp, events: [], job, resume: { label: 'Synthetic CV', version: 1 }, match: null } });
    if (['/api/v1/applications', '/api/v1/ai-match-tasks', '/api/v1/ai-connections', '/api/v1/interview-sessions', '/api/v1/tailored-cvs'].includes(path)) return route.fulfill({ json: { data: [] } });
    return route.fulfill({ status: 404, json: { detail: 'Unexpected synthetic test request.' } });
  });
  return (path: string) => calls.get(path) ?? 0;
}

async function expectOne(count: (path: string) => number, ...paths: string[]) {
  for (const path of paths) await expect.poll(() => count(path), { message: path }).toBe(1);
}

test('dashboard starts each request once', async ({ page }) => {
  const count = await mockApi(page);
  await page.goto('/#/dashboard');
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expectOne(count, '/api/auth/status', '/api/v1/dashboard', '/api/v1/applications');
  expect(count('/api/v1/resumes')).toBe(0);
});

test('new application shares no redundant workspace resume loads', async ({ page }) => {
  const count = await mockApi(page);
  await page.goto('/#/applications/new');
  await page.getByLabel('Saved job').selectOption(job.id);
  await expect(page.getByLabel('CV version').locator('option', { hasText: 'Synthetic CV' })).toBeAttached();
  await expect(page.getByText('No saved tailored CVs available for this job.')).toBeVisible();
  await expectOne(count, '/api/auth/status', '/api/v1/jobs', '/api/v1/resumes', `/api/v1/resumes/${version.resumeId}/versions`, '/api/v1/tailored-cvs');
});

test('job detail loads match and tailored history once', async ({ page }) => {
  const count = await mockApi(page);
  await page.goto(`/#/jobs/${job.id}`);
  await expect(page.getByText('No saved matches for this job.')).toBeVisible();
  await expectOne(count, '/api/auth/status', '/api/v1/jobs', '/api/v1/resumes', `/api/v1/resumes/${version.resumeId}/versions`, '/api/v1/ai-match-tasks', '/api/v1/tailored-cvs');
});

test('studio and selected job history each load once', async ({ page }) => {
  const count = await mockApi(page);
  await page.goto('/#/cv/tailored');
  await expect(page.getByRole('combobox', { name: 'Select job for tailored CV management' })).toHaveValue(job.id);
  await expectOne(count, '/api/auth/status', '/api/v1/tailored-cvs/studio', '/api/v1/tailored-cvs');
  expect(count('/api/v1/resumes')).toBe(0);
});

test('CV extraction polls once initially and continues until ready', async ({ page }) => {
  const count = await mockApi(page, true);
  const detailPath = `/api/v1/resumes/${version.resumeId}/versions/${version.id}`;
  const artifactPath = `${detailPath}/cv-enrichment-artifacts`;
  await page.goto(`/#/cv/${version.id}`);
  await expect(page.getByRole('heading', { name: 'CV editor' })).toBeVisible();
  await expectOne(count, '/api/auth/status', '/api/v1/resumes', `/api/v1/resumes/${version.resumeId}/versions`, detailPath, artifactPath);
  await expect.poll(() => count(detailPath)).toBe(2);
  await expect(page.getByLabel('CV source (Markdown)')).toHaveValue('Synthetic experience.');
});

test('interview preparation loads its sources once', async ({ page }) => {
  const count = await mockApi(page);
  await page.goto('/#/interviews');
  await expect(page.getByRole('heading', { name: 'Interview preparation' })).toBeVisible();
  await expectOne(count, '/api/auth/status', '/api/v1/applications', '/api/v1/interview-sessions');
  expect(count('/api/v1/ai-connections')).toBe(0);
});

test('settings loads the browser-local connection list without server requests', async ({ page }) => {
  const count = await mockApi(page);
  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expectOne(count, '/api/auth/status');
  expect(count('/api/v1/ai-connections')).toBe(0);
  expect(count('/api/v1/codex')).toBe(0);
});

test('application detail loads once and refreshes on navigation', async ({ page }) => {
  const count = await mockApi(page);
  await page.goto('/#/applications/application-synthetic');
  await expect(page.getByRole('region', { name: 'Application details' })).toBeVisible();
  await expectOne(count, '/api/auth/status', '/api/v1/applications/application-synthetic');
  await page.getByRole('link', { name: 'Back to applications' }).click();
  await page.getByRole('link', { name: 'New application' }).click();
  await expect(page.getByLabel('Saved job')).toBeVisible();
  await expectOne(count, '/api/v1/applications', '/api/v1/jobs', '/api/v1/resumes', `/api/v1/resumes/${version.resumeId}/versions`);
});
