import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/dashboard', route => route.fulfill({ json: { activity: [], tasks: [] } }));
});

test('dashboard counts and filters persisted applications', async ({ page }) => {
  const items = Array.from({ length: 6 }, (_, index) => ({ id: `app-${index}`, status: index < 5 ? 'interview' : 'saved', updatedAt: '2026-01-01T00:00:00.000Z', job: { title: `Role ${index}`, company: 'Example' }, resume: { label: 'Synthetic CV', version: 1 } }));
  await page.route('**/api/v1/applications', route => route.fulfill({ json: { data: items } }));
  await page.goto('/');
  await expect(page.locator('#dashboard-pipeline')).toContainText('Interview');
  await expect(page.getByRole('button', { name: 'Interview 5' })).toBeVisible();
  await expect(page.locator('#dashboard-recent-applications a.list-item')).toHaveCount(5);
  await page.getByRole('button', { name: 'Saved 1' }).click();
  await expect(page.locator('#dashboard-recent-applications a.list-item')).toHaveCount(1);
  await expect(page.getByRole('link', { name: /Role 5/ })).toHaveAttribute('href', '#/applications/app-5');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Interview 5' })).toBeVisible();
});

test('add job accepts a URL and manual details', async ({ page }) => {
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [] } }));
  await page.goto('/#/jobs/new');
  const url = page.getByLabel('Job URL');
  const role = page.getByLabel('Role', { exact: true });
  await expect(url).toBeVisible();
  expect(await url.evaluate((input, roleInput) => Boolean(input.compareDocumentPosition(roleInput) & Node.DOCUMENT_POSITION_FOLLOWING), await role.elementHandle())).toBe(true);
  await expect(page.getByLabel('Company', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Job description', { exact: true })).toBeVisible();
});

test('views, document review, notes and keyboard dismissal', async ({ page }) => {
  await page.goto('/#/cv/CV02');
  await page.getByRole('button', { name: 'Mark as reviewed' }).click();
  await expect(page.getByText('Reviewed', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await page.goto('/#/interviews');
  await expect(page.getByRole('heading', { name: 'Interview preparation' })).toBeVisible();
  for (const [route, title] of [['cv', 'My CVs'], ['jobs', 'Jobs'], ['applications', 'Applications'], ['interviews', 'Interview preparation'], ['settings', 'Settings']]) {
    await page.goto(`/#/${route}`);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText(title);
  }
  await page.goto('/');
  await page.getByRole('link', { name: 'Add job', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('CV detail keeps a file-first Markdown editor and readable live preview', async ({ page }) => {
  await page.goto('/#/cv/CV02');
  await expect(page.getByRole('heading', { level: 1, name: 'CV editor' })).toBeVisible();
  await expect(page.locator('#cv-editor')).toContainText('Markdown editor');
  const source = page.getByLabel('CV source (Markdown)');
  await source.fill('# Candidate\n\n## Summary\n\nReviewed **source** summary.\n\n- Verified note');
  await expect(page.locator('#cv-preview').getByRole('heading', { level: 1, name: 'Candidate' })).toBeVisible();
  await expect(page.locator('#cv-preview')).toContainText('Reviewed source summary.');
  await expect(page.locator('#cv-preview').getByRole('listitem')).toHaveText('Verified note');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('.live-notice')).toContainText('CV changes saved locally.');
});

test('CV source and preview use full width in vertical order', async ({ page }) => {
  await page.goto('/#/cv/CV02');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const layout = await page.locator('.cv-file-layout').boundingBox();
    const source = await page.locator('#cv-editor').boundingBox();
    const preview = await page.locator('#cv-preview').boundingBox();
    expect(layout && source && preview).toBeTruthy();
    expect(Math.abs(source!.width - layout!.width)).toBeLessThan(1);
    expect(Math.abs(preview!.width - layout!.width)).toBeLessThan(1);
    expect(preview!.y).toBeGreaterThanOrEqual(source!.y + source!.height);
  }
});

test('CV preview preserves extracted line breaks and bullet lists', async ({ page }) => {
  await page.goto('/#/cv/CV02');
  await page.getByLabel('CV source (Markdown)').fill('Candidate Name\nContact information\n\nSUMMARY\nFirst line\nSecond line\n\nSKILLS\n● Backend engineering\n• Databases\n- Markdown item');
  const preview = page.locator('#cv-preview');
  await expect(preview.locator('p').first()).toHaveText('Candidate Name\nContact information');
  await expect(preview.locator('p').first()).toHaveCSS('white-space', 'pre-line');
  await expect(preview.locator('li')).toHaveText(['Backend engineering', 'Databases', 'Markdown item']);
  await expect(preview.locator('ul')).toHaveCSS('list-style-type', 'disc');
});

test('live preview renders semantic Markdown without executing HTML on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/#/cv/CV02');
  await page.getByLabel('CV source (Markdown)').fill('# Candidate\n\n## Experience\n\n- **Engineer** with *focus*\n\n<img src=x onerror="window.previewExecuted=true">');
  const preview = page.getByRole('article', { name: 'CV live preview' });
  await expect(preview.getByRole('heading', { name: 'Experience' })).toBeVisible();
  await expect(preview.locator('li strong')).toHaveText('Engineer');
  await expect(preview.locator('li em')).toHaveText('focus');
  await expect(preview.locator('img')).toHaveCount(0);
  await expect(preview).toContainText('<img src=x');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('live preview preserves escaped PDF text and numbered list formatting', async ({ page }) => {
  await page.goto('/#/cv/CV02');
  await page.getByLabel('CV source (Markdown)').fill(String.raw`## R&D \#1

Literal \*stars\* and \\ path, \[profile\], \<tag\>

3. ***Lead \*engineer\****
4) **Built \_systems\_**
`);
  const preview = page.getByRole('article', { name: 'CV live preview' });
  await expect(preview.getByRole('heading', { name: 'R&D #1' })).toBeVisible();
  await expect(preview.locator('p')).toHaveText('Literal *stars* and \\ path, [profile], <tag>');
  await expect(preview.locator('p em')).toHaveCount(0);
  await expect(preview.locator('ol')).toHaveAttribute('start', '3');
  await expect(preview.locator('ol li')).toHaveText(['Lead *engineer*', 'Built _systems_']);
  await expect(preview.locator('ol li').first().locator('strong em')).toHaveText('Lead *engineer*');
  await expect(preview.locator('ol li').last().locator('strong')).toHaveText('Built _systems_');
  await expect(preview.locator('tag')).toHaveCount(0);
});

test('long CV preview does not overlap local import controls while scrolling', async ({ page }) => {
  await page.goto('/#/cv/CV02');
  await page.getByLabel('CV source (Markdown)').fill(Array.from({ length: 90 }, (_, i) => `● Experience item ${i + 1}`).join('\n'));
  const preview = page.locator('#cv-preview');
  const localImport = page.locator('#cv-local-import');
  await localImport.scrollIntoViewIfNeeded();
  const previewBox = await preview.boundingBox();
  const importBox = await localImport.boundingBox();
  expect(previewBox).not.toBeNull();
  expect(importBox).not.toBeNull();
  expect(previewBox!.y + previewBox!.height).toBeLessThanOrEqual(importBox!.y);
});

test('review tailored CV previews the approved version and uses the PDF export action', async ({ page }) => {
  await page.goto('/#/sample-applications/A02/flow/review');
  await expect(page.getByRole('heading', { level: 1, name: 'Review tailored CV' })).toBeVisible();
  await expect(page.locator('#flow-preview .resume-document')).toBeVisible();
  await expect(page.locator('#flow-export')).toContainText('US Letter');
  await expect(page.getByRole('button', { name: 'Export PDF' })).toBeEnabled();
});


test('CV manager exposes review state and the selected document action', async ({ page }) => {
  await page.goto('/#/cv');
  await page.getByRole('button', { name: /Backend CV v2/i }).click();
  const selected = page.locator('#cv-selection');
  await expect(selected).toContainText('CV02');
  await expect(selected).toContainText('Needs review');
  await page.getByRole('button', { name: 'Mark as reviewed' }).click();
  await expect(selected).toContainText('Reviewed');
  await expect(selected.getByRole('link', { name: 'Open document' })).toHaveAttribute('href', '#/cv/CV02');
});

test('selected and adjacent hovered list items retain separate visual states', async ({ page }) => {
  await page.goto('/#/cv');
  const items = page.locator('#cv-documents .list-item');
  await items.nth(0).click();
  await items.nth(1).hover();
  await expect(items.nth(0)).toHaveAttribute('aria-pressed', 'true');
  const [selected, hovered] = await Promise.all([items.nth(0), items.nth(1)].map(item => item.evaluate(element => {
    const style = getComputedStyle(element);
    return { boxShadow: style.boxShadow, outlineStyle: style.outlineStyle, radius: style.borderTopLeftRadius };
  })));
  expect(selected.boxShadow).not.toBe('none');
  expect(hovered.boxShadow).not.toBe('none');
  expect(hovered.outlineStyle).toBe('none');
  expect(selected.radius).toBe(hovered.radius);
});


test('AI settings disclose browser-local connections without collecting secrets', async ({ page }) => {
  await page.route('**/api/v1/codex', route => route.fulfill({ json: { state: 'unavailable', message: 'Runner not configured.' } }));
  await page.goto('/#/settings');
  await expect(page.getByText(/Add one or more AI connections.*never sent to or retained by the server/)).toBeVisible();
  await expect(page.getByText(/CLI connections are managed here; running AI tasks through a CLI is not supported yet/)).toBeVisible();
  await expect(page.getByText('No AI connections yet. Add a BYOK API or CLI connection.')).toBeVisible();
  await page.getByRole('button', { name: 'Add connection' }).click();
  await expect(page.getByLabel('API key')).toHaveAttribute('type', 'password');
  await expect(page.getByLabel('API key')).not.toHaveAttribute('placeholder');
  await page.getByLabel('Connection type').selectOption('cli');
  await expect(page.getByLabel('Provider', { exact: true })).toHaveValue('codex');
  await page.getByLabel('Connection name').fill('Local Codex');
  await page.getByRole('button', { name: 'Save connection' }).click();
  await expect(page.getByText('Unavailable · Runner not configured.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run checklist for Local Codex' })).toBeDisabled();
});

test('saved jobs search filters persisted jobs without showing sample applications', async ({ page }) => {
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [
    { id: 'one', title: 'Engineer', company: 'Example', description: 'Build systems', sourceUrl: '' },
    { id: 'two', title: 'Designer', company: 'Studio', description: 'Design systems', sourceUrl: '' },
  ] } }));
  await page.goto('/#/jobs');
  const saved = page.locator('#jobs-list');
  await expect(saved.locator('.list-item')).toHaveCount(2);
  await page.getByLabel('Search saved jobs').fill('Studio');
  await expect(saved.locator('.list-item')).toHaveCount(1);
  await expect(saved).toContainText('Designer');
  await expect(saved).not.toContainText('Engineer');
});

test('applications use an expandable grouped list instead of a horizontal board', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/sample-applications');
  const grouped = page.getByRole('region', { name: /applications grouped by stage/i });
  await expect(grouped).toBeVisible();
  await expect(page.getByRole('button', { name: /collapse interview applications, 2 total/i })).toBeVisible();
  await expect(grouped.locator('.grouped-application-card:visible')).toHaveCount(2);
  const firstCard = grouped.locator('.grouped-application-card:visible').first();
  const titleBox = await firstCard.locator('.identity b').boundingBox(), companyBox = await firstCard.locator('.identity small').boundingBox(), cardBox = await firstCard.boundingBox();
  expect(companyBox?.y).toBeGreaterThan((titleBox?.y || 0) + (titleBox?.height || 0));
  expect(cardBox?.height).toBeLessThanOrEqual(82);
  await page.getByRole('button', { name: /expand applied applications, 3 total/i }).click();
  await expect(grouped.locator('.grouped-application-card:visible')).toHaveCount(3);
  expect(await grouped.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test('uploads reject disguised content and keep valid files queued for extraction', async ({ page }) => {
  const timestamp = '2025-01-01T00:00:00.000Z';
  const resumeId = 'resume-test-id';
  const versionId = 'version-test-id';
  const version = {
    id: versionId, resumeId, version: 1,
    document: { filename: 'cv.pdf', mimeType: 'application/pdf', byteSize: 8, checksum: `sha256:${'a'.repeat(64)}`, uploadedAt: timestamp },
    extractionStatus: 'queued', reviewStatus: 'not_ready', extractionFailureCategory: null, content: null,
    createdAt: timestamp, updatedAt: timestamp,
  };
  let created = 0;
  let uploaded = 0;
  await page.route('**/api/v1/resumes', route => route.request().method() === 'POST'
    ? (created++, route.fulfill({ json: { id: resumeId, label: 'cv.pdf', createdAt: timestamp, updatedAt: timestamp, latestVersion: null } }))
    : route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
  await page.route(`**/api/v1/resumes/${resumeId}/versions`, route => {
    uploaded++;
    return route.fulfill({ json: version });
  });
  await page.route(`**/api/v1/resumes/${resumeId}/versions/${versionId}`, route => route.fulfill({ json: version }));
  await page.goto('/#/cv/upload');
  await expect(page.getByText('Drop a CV here', { exact: true })).toBeVisible();
  await page.getByLabel('CV file').setInputFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<html>bad</html>') });
  await expect(page.getByText('cv.pdf', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Upload CV' }).click();
  await expect(page.locator('.form-error')).toContainText('file signature');
  expect(created).toBe(0);
  await page.getByLabel('CV file').setInputFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n') });
  await page.getByRole('button', { name: 'Upload CV' }).click();
  await expect(page.getByText('Extraction status: Queued', { exact: true })).toBeVisible();
  expect(created).toBe(1);
  expect(uploaded).toBe(1);
});

test('archiving a CV protects unsaved edits and handles failure before removing every version', async ({ page }) => {
  const resumeId = 'archive-resume';
  const timestamp = '2025-01-01T00:00:00.000Z';
  const version = (id: string) => ({
    id, resumeId, version: 1, createdAt: timestamp, updatedAt: timestamp,
    extractionStatus: 'ready', reviewStatus: 'needs_review', extractionFailureCategory: null,
    content: { source: 'parsed', parsedText: 'Synthetic source', editedText: null, revision: 'revision-1' },
  });
  let attempts = 0;
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [{ id: resumeId, label: 'Synthetic CV', createdAt: timestamp }], page: { nextCursor: null } } }));
  await page.route(`**/api/v1/resumes/${resumeId}/versions`, route => route.fulfill({ json: { data: [version('version-one'), version('version-two')] } }));
  await page.route(`**/api/v1/resumes/${resumeId}`, route => {
    expect(route.request().method()).toBe('DELETE');
    attempts++;
    return attempts === 1 ? route.fulfill({ status: 404, json: { detail: 'CV not found.' } }) : route.fulfill({ status: 204 });
  });
  await page.goto('/#/cv/version-one');
  const source = page.getByLabel('CV source (Markdown)');
  await expect(source).toHaveValue('Synthetic source');
  await source.fill('Unsaved synthetic changes');
  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('Unsaved changes will be discarded');
    await dialog.dismiss();
  });
  await page.getByRole('button', { name: 'Archive CV' }).click();
  expect(attempts).toBe(0);
  await expect(source).toHaveValue('Unsaved synthetic changes');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Archive CV' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'CV not found.' })).toBeVisible();
  await expect(source).toHaveValue('Unsaved synthetic changes');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Archive CV' }).click();
  await expect(page).toHaveURL(/#\/cv$/);
  await expect(page.getByRole('heading', { name: 'My CVs' })).toBeVisible();
  await expect(page.locator('#cv-documents')).not.toContainText('Synthetic CV');
  await expect(page.locator('.live-notice')).toContainText('CV archived.');
  expect(attempts).toBe(2);
});

test('dashboard handles empty, loading and error states', async ({ page }) => {
  const { promise: pending, resolve: release } = Promise.withResolvers<void>();
  let requests = 0;
  await page.route('**/api/v1/applications', async route => {
    if (++requests === 1) { await pending; return route.fulfill({ status: 503 }); }
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto('/');
  await expect(page.getByRole('status').filter({ hasText: 'Loading dashboard' })).toBeVisible();
  release();
  await expect(page.getByRole('alert').filter({ hasText: 'Applications could not be loaded' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('No applications yet. Create one from a saved job.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Saved 0' })).toBeVisible();
});

test('dashboard loads persisted activity and actions independently and retries failures', async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  let attempts = 0;
  await page.route('**/api/v1/applications', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/dashboard', async route => {
    if (++attempts === 1) { await promise; return route.fulfill({ status: 503 }); }
    return route.fulfill({ json: {
      activity: [{ id: 'event-1', applicationId: 'app-1', type: 'status_changed', oldStatus: 'saved', newStatus: 'applied', note: 'Sent', createdAt: '2026-01-01T12:00:00.000Z', job: { title: 'Engineer', company: 'Example' } }],
      tasks: [{ applicationId: 'app-1', text: 'Follow up', dueAt: '2026-01-02T12:00:00.000Z', job: { title: 'Engineer', company: 'Example' } }, { applicationId: 'app-2', text: 'Prepare questions', dueAt: null, job: { title: 'Designer', company: 'Other' } }],
    } });
  });
  await page.goto('/');
  await expect(page.getByText('No applications yet. Create one from a saved job.')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Loading activity and next actions' })).toBeVisible();
  resolve();
  await expect(page.getByRole('alert').filter({ hasText: 'Activity and next actions could not be loaded' })).toBeVisible();
  await expect(page.getByText('No next actions yet.', { exact: false })).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry activity and next actions' }).press('Enter');
  const tasks = page.locator('#dashboard-tasks');
  await expect(tasks.locator('a')).toHaveCount(2);
  await expect(tasks.locator('a').first()).toContainText('Follow up');
  await expect(tasks.locator('time')).toHaveAttribute('datetime', '2026-01-02T12:00:00.000Z');
  await expect(tasks.locator('a').last()).toContainText('No due date');
  await expect(tasks.locator('a').first()).toHaveAttribute('href', '#/applications/app-1');
  await expect(page.locator('#dashboard-activity')).toContainText('Saved → Applied');
  await expect(page.locator('#dashboard-activity')).toContainText('Sent');
});

test('fonts, responsive geometry, hit targets and reduced motion', async ({ page }) => {
  await page.route('**/api/v1/applications', route => route.fulfill({ json: { data: [] } }));
  await page.goto('/');
  await page.evaluate(async () => { await document.fonts.ready; });
  const fonts = await page.evaluate(() => ({ check: document.fonts.check('400 14px Geist') && document.fonts.check('500 14px Geist'), loaded: [...document.fonts].some(f => f.family.replaceAll('"', '') === 'Geist' && f.status === 'loaded') }));
  expect(fonts.check && fonts.loaded).toBe(true);
  for (const width of [1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect(page.locator('h1')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const undersized = await page.locator('button,a,input,select,textarea').evaluateAll(elements => elements.filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && (r.width < 43.9 || r.height < 43.9); }).map(el => el.outerHTML.slice(0,120)));
    expect(undersized).toEqual([]);
    await page.screenshot({ path: `test-results/dashboard-${width}.png`, fullPage: true });
  }
  await page.getByLabel('Open navigation').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Open navigation')).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
});

test('primary button foreground stays readable over its dark background', async ({ page }) => {
  await page.goto('/#/cv');
  const upload = page.getByRole('link', { name: 'Upload CV' });
  await expect(upload).toBeVisible();
  expect(await upload.evaluate(element => getComputedStyle(element).color)).toBe('rgb(255, 255, 255)');
  expect(await upload.locator('svg').evaluate(element => getComputedStyle(element).color)).toBe('rgb(255, 255, 255)');
});
