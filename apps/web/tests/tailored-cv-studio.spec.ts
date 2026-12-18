import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

import { seedActiveAPIConnection } from './helpers/ai-connections';

const jobs = [
  { id: 'job-a', title: 'Backend Engineer', company: 'Example Labs', description: 'Build reliable services.', archived: true },
  { id: 'job-b', title: 'Platform Engineer', company: 'Example Group', description: 'Support platform work.', archived: false },
];
const timestamp = '2026-01-01T00:00:00.000Z';

test('Studio protects unsaved edits when switching jobs and removes a job after its final draft is deleted', async ({ page }) => {
  const remaining = new Map(jobs.map(job => [job.id, [{ id: `draft-${job.id}`, createdAt: timestamp, reviewedAt: null, model: 'synthetic-model' }]]));
  const drafts = new Map(jobs.map(job => [`draft-${job.id}`, {
    id: `draft-${job.id}`, jobId: job.id, resumeId: 'resume-synthetic', resumeVersionId: 'version-synthetic', sourceRevision: 'source-revision',
    model: 'synthetic-model', revision: `revision-${job.id}`, reviewedAt: null, createdAt: timestamp,
    sourceText: 'Synthetic source CV.', blocks: [{ text: 'Synthetic experience.', evidence: null }],
  }]));
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
  await page.route('**/api/v1/tailored-cvs/studio', route => route.fulfill({ json: { data: jobs } }));
  await page.route('**/api/v1/tailored-cvs**', route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const path = url.pathname;
    if (method === 'GET' && path.endsWith('/studio')) return route.fulfill({ json: { data: jobs } });
    const job = url.searchParams.get('jobId');
    if (method === 'GET' && job) return route.fulfill({ json: { data: remaining.get(job) ?? [] } });
    const draft = drafts.get(url.pathname.split('/').at(-1) ?? '');
    if (method === 'GET' && draft) return route.fulfill({ json: draft });
    if (method === 'DELETE' && draft) {
      remaining.set(draft.jobId, []);
      drafts.delete(draft.id);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found' } });
  });

  await page.goto('/#/cv/tailored');
  const picker = page.getByRole('combobox', { name: 'Select job for tailored CV management' });
  await expect(picker).toHaveValue('job-a');
  await expect(picker.locator('option', { hasText: 'Archived' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Open draft' }).click();
  await page.getByRole('region', { name: 'Tailored draft editor' }).locator('textarea').first().fill('Unsaved synthetic edit.');

  page.once('dialog', dialog => dialog.dismiss());
  await picker.selectOption('job-b');
  await expect(picker).toHaveValue('job-a');
  page.once('dialog', dialog => dialog.accept());
  await picker.selectOption('job-b');
  await expect(picker).toHaveValue('job-b');
  await picker.selectOption('job-a');
  await page.getByRole('button', { name: 'Open draft' }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Delete draft' }).click();
  await expect(picker).toHaveValue('job-b');
  await expect(picker.locator('option')).toHaveCount(1);
});

test('Studio retries a failed catalog and offers Jobs when no drafts remain', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
  await page.route('**/api/v1/tailored-cvs/studio', route => ++attempts === 1
    ? route.fulfill({ status: 503, json: { detail: 'Catalog unavailable.' } })
    : route.fulfill({ json: { data: [] } }));
  await page.goto('/#/cv/tailored');
  await expect(page.getByRole('alert').filter({ hasText: 'Catalog unavailable.' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry loading tailored CVs' }).click();
  await expect(page.getByText('No saved tailored CVs yet.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse jobs' })).toHaveAttribute('href', '#/jobs');
});

test('stale export stays open and closing invalidates a pending cover letter', async ({ page }) => {
  const draft = {
    id: 'draft-reviewed', jobId: 'job-b', resumeId: 'resume-synthetic', resumeVersionId: 'version-synthetic', sourceRevision: 'source-revision',
    model: 'synthetic-model', revision: 'draft-revision', reviewedAt: timestamp, createdAt: timestamp,
    sourceText: 'Built a reliable service.', blocks: [{ text: 'Built a reliable service.', evidence: 'Built a reliable service.' }],
  };
  const { promise: received, resolve: requestReceived } = Promise.withResolvers<void>();
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  await seedActiveAPIConnection(page, { provider: 'custom', baseURL: 'https://provider.example/v1', model: 'synthetic-model', apiKey: 'synthetic-key' });
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
  await page.route('**/api/v1/tailored-cvs**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/export')) return route.fulfill({ status: 409, json: { detail: 'Export requires the current saved and reviewed draft revision.' } });
    if (url.pathname.endsWith('/cover-letter')) return route.fulfill({ json: { text: null } });
    if (url.pathname.endsWith('/studio')) return route.fulfill({ json: { data: [jobs[1]] } });
    if (url.searchParams.has('jobId')) return route.fulfill({ json: { data: [draft] } });
    return route.fulfill({ json: draft });
  });
  await page.route('https://provider.example/v1/chat/completions', async route => {
    requestReceived();
    await released;
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ text: 'Late synthetic letter.' }) } }] } }).catch(() => {});
  });
  await page.goto('/#/cv/tailored');
  await page.getByRole('button', { name: 'Open draft' }).click();
  await page.getByRole('button', { name: 'Preview CV' }).click();
  const preview = page.getByRole('dialog', { name: 'Tailored CV preview' });
  await preview.getByRole('button', { name: 'Download PDF' }).click();
  await expect(preview.getByRole('alert')).toContainText('current saved and reviewed draft revision');
  await expect(preview).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Preview CV' }).click();
  await expect(preview.getByRole('alert')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Generate cover letter' }).click();
  const letter = page.getByRole('dialog', { name: 'AI cover letter' });
  await letter.getByRole('checkbox').check();
  await letter.getByRole('button', { name: 'Generate cover letter' }).click();
  await received;
  const failed = page.waitForEvent('requestfailed', request => request.url() === 'https://provider.example/v1/chat/completions');
  await page.keyboard.press('Escape');
  await failed;
  release();
  await page.getByRole('button', { name: 'Generate cover letter' }).click();
  await expect(letter.getByLabel('Cover letter draft')).toHaveCount(0);
  await expect(letter.getByRole('checkbox')).not.toBeChecked();
});

test('retries loading a letter and ignores a response from a closed editor', async ({ page }) => {
  const draft = {
    id: 'draft-reviewed', jobId: 'job-b', resumeId: 'resume-synthetic', resumeVersionId: 'version-synthetic', sourceRevision: 'source-revision',
    model: 'synthetic-model', revision: 'draft-revision', reviewedAt: timestamp, createdAt: timestamp,
    sourceText: 'Built a reliable service.', blocks: [{ text: 'Built a reliable service.', evidence: 'Built a reliable service.' }],
  };
  const { promise: started, resolve: markStarted } = Promise.withResolvers<void>();
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  let loads = 0;
  let requests = 0;
  page.on('request', request => { if (request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/cover-letter')) requests++; });
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
  await page.route('**/api/v1/tailored-cvs**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/cover-letter')) {
      loads++;
      if (loads === 1) return route.fulfill({ status: 503, json: { detail: 'Load unavailable.' } });
      if (loads === 2) {
        markStarted(); await released;
        return route.fulfill({ json: { text: 'Stale letter.' } }).catch(() => {});
      }
      return route.fulfill({ json: { text: 'Saved synthetic letter.' } });
    }
    if (url.pathname.endsWith('/studio')) return route.fulfill({ json: { data: [jobs[1]] } });
    if (url.searchParams.has('jobId')) return route.fulfill({ json: { data: [draft] } });
    return route.fulfill({ json: draft });
  });
  await page.goto('/#/cv/tailored');
  await page.getByRole('button', { name: 'Open draft' }).click();
  await page.getByRole('button', { name: 'Generate cover letter' }).click();
  const dialog = page.getByRole('dialog', { name: 'AI cover letter' });
  await expect(dialog.getByRole('alert').filter({ hasText: 'Load unavailable.' })).toBeVisible();
  expect(requests).toBe(1);
  await dialog.getByRole('button', { name: 'Retry loading cover letter' }).click();
  await started;
  expect(requests).toBe(2);
  await expect(dialog.getByText('Loading saved cover letter…')).toBeVisible();
  const canceled = page.waitForEvent('requestfailed', request => request.url().endsWith('/cover-letter'));
  await page.keyboard.press('Escape');
  await canceled;
  await page.getByRole('button', { name: 'Generate cover letter' }).click();
  await expect(dialog.getByLabel('Cover letter draft')).toHaveValue('Saved synthetic letter.');
  expect(requests).toBe(3);
  release();
  await expect(dialog.getByLabel('Cover letter draft')).toHaveValue('Saved synthetic letter.');
});

test('generates an editable letter only after explicit consent', async ({ page }) => {
  const draft = {
    id: 'draft-reviewed', jobId: 'job-b', resumeId: 'resume-synthetic', resumeVersionId: 'version-synthetic', sourceRevision: 'source-revision',
    model: 'synthetic-model', revision: 'draft-revision', reviewedAt: timestamp, createdAt: timestamp,
    sourceText: 'Built a reliable service.', blocks: [{ text: 'Built a reliable service.', evidence: 'Built a reliable service.' }],
  };
  let calls = 0;
  let savedLetter: string | null = null;
  let failSave = true;
  await seedActiveAPIConnection(page, { provider: 'custom', baseURL: 'https://provider.example/v1', model: 'synthetic-model', apiKey: 'synthetic-key' });
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
  await page.route('**/api/v1/tailored-cvs**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/cover-letter')) {
      if (route.request().method() === 'PUT') {
        expect(url.pathname).toBe('/api/v1/tailored-cvs/draft-reviewed/cover-letter');
        if (failSave) { failSave = false; return route.fulfill({ status: 503, json: { detail: 'Save unavailable.' } }); }
        savedLetter = route.request().postDataJSON().text;
      }
      return route.fulfill({ json: { text: savedLetter } });
    }
    if (url.pathname.endsWith('/export')) return route.fulfill({ body: '%PDF-synthetic', contentType: 'application/pdf' });
    if (url.pathname.endsWith('/studio')) return route.fulfill({ json: { data: [jobs[1]] } });
    if (url.searchParams.has('jobId')) return route.fulfill({ json: { data: [draft] } });
    return route.fulfill({ json: draft });
  });
  let failProvider = false;
  await page.route('https://provider.example/v1/chat/completions', route => {
    calls++;
    const body = route.request().postDataJSON();
    expect(JSON.parse(body.messages[1].content).approach).toBe('Use a short, direct opening.');
    if (failProvider) return route.fulfill({ status: 503, body: 'private provider response' });
    return route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ text: 'I built a reliable service.' }) } }] } });
  });
  await page.goto('/#/cv/tailored');
  await page.getByRole('button', { name: 'Open draft' }).click();
  await page.screenshot({ path: 'test-results/tailored-studio-desktop-synthetic.png', fullPage: true });
  await page.getByRole('button', { name: 'Preview CV' }).click();
  const preview = page.getByRole('dialog', { name: 'Tailored CV preview' });
  await preview.screenshot({ path: 'test-results/tailored-preview-desktop-synthetic.png' });
  const pdfDownload = page.waitForEvent('download');
  await preview.getByRole('button', { name: 'Download PDF' }).click();
  expect((await pdfDownload).suggestedFilename()).toBe('tailored-cv.pdf');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Preview CV' })).toBeFocused();
  await page.getByRole('button', { name: 'Generate cover letter' }).click();
  const dialog = page.getByRole('dialog', { name: 'AI cover letter' });
  await dialog.screenshot({ path: 'test-results/cover-letter-desktop-synthetic.png' });
  await dialog.getByRole('button', { name: 'Lead with a result' }).click();
  await dialog.getByLabel('Cover letter approach (optional)').fill('Use a short, direct opening.');
  expect(calls).toBe(0);
  await expect(dialog.getByRole('button', { name: 'Generate cover letter' })).toBeDisabled();
  await dialog.getByRole('checkbox').check();
  await dialog.getByLabel('Cover letter approach (optional)').fill('Changed direction');
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  await dialog.getByLabel('Cover letter approach (optional)').fill('Use a short, direct opening.');
  await dialog.getByRole('checkbox').check();
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('lokr.ai.connections.v1')!);
    const active = state.connections.find((connection: { id: string }) => connection.id === state.activeId);
    active.model = 'changed-model';
    localStorage.setItem('lokr.ai.connections.v1', JSON.stringify(state));
  });
  await dialog.getByRole('button', { name: 'Generate cover letter' }).click();
  await expect(dialog.getByRole('alert')).toContainText('settings changed');
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  expect(calls).toBe(0);
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Generate cover letter' }).click();
  await expect(dialog.getByLabel('Cover letter draft')).toHaveValue('I built a reliable service.');
  await dialog.getByLabel('Cover letter draft').fill('My edited synthetic letter.');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download .txt' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('cover-letter.txt');
  expect(await readFile((await file.path())!, 'utf8')).toBe('My edited synthetic letter.');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await dialog.getByRole('button', { name: 'Copy letter' }).click();
  await expect(dialog.getByRole('status').filter({ hasText: 'Copied to clipboard.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('My edited synthetic letter.');
  failProvider = true;
  await dialog.getByRole('checkbox').check();
  page.once('dialog', prompt => prompt.accept());
  await dialog.getByRole('button', { name: 'Generate cover letter' }).click();
  await expect(dialog.getByRole('alert')).toContainText('HTTP 503');
  await expect(dialog.getByLabel('Cover letter draft')).toHaveValue('My edited synthetic letter.');
  await dialog.getByRole('button', { name: 'Save cover letter' }).click();
  await expect(dialog.getByRole('alert').filter({ hasText: 'Save unavailable.' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Save cover letter' }).click();
  await expect(dialog.getByText('Cover letter saved.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Generate cover letter' }).click();
  await expect(dialog.getByLabel('Cover letter draft')).toHaveValue('My edited synthetic letter.');
  await dialog.getByLabel('Cover letter draft').fill('Unsaved change.');
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.screenshot({ path: 'test-results/cover-letter-mobile-synthetic.png' });
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(calls).toBe(2);
  page.once('dialog', prompt => prompt.accept());
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Generate cover letter' })).toBeFocused();
});
