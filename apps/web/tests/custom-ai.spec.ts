import { expect, test } from '@playwright/test';

const timestamp = '2026-01-01T00:00:00.000Z';
const resumeId = 'resume_synthetic_1';
const versionId = 'version_synthetic_1';
const jobId = 'job_synthetic_1';
const cv = 'Synthetic Candidate\nExperience: Built TypeScript services for Example Labs.\nExample Labs — Senior Engineer | 2021 – 2026\nExample Labs — Engineer | 2019 – 2021\nEducation: BSc Computer Science, Example University, 2012 – 2017.\nSkills: Go, SQL';
const job = 'Example Corp seeks an engineer to build TypeScript services and support data migrations.';
const version = {
  id: versionId, resumeId, version: 1,
  document: { filename: 'synthetic.pdf', mimeType: 'application/pdf', byteSize: 9, checksum: `sha256:${'a'.repeat(64)}`, uploadedAt: timestamp },
  extractionStatus: 'ready', reviewStatus: 'reviewed', extractionFailureCategory: null,
  content: { parsedText: cv, editedText: null, source: 'parsed', revision: 'revision_synthetic_1', reviewedAt: timestamp },
  createdAt: timestamp, updatedAt: timestamp,
};
const otherVersion = { ...version, id: 'version_synthetic_2', version: 2 };

for (const provider of ['openrouter', 'custom', '9router'] as const) test(`${provider} disclosure and tailoring use the selected destination`, async ({ page }) => {
  const liveNine = process.env.LOKR_NINE_LIVE_TEST === '1';
  const live = process.env.LOKR_CUSTOM_LIVE_TEST === '1' || liveNine;
  test.skip(live && provider !== (liveNine ? '9router' : 'openrouter'), 'Live test uses its selected provider only.');
  test.setTimeout(120_000);
  const apiKey = live ? process.env.LOKR_CUSTOM_TEST_KEY : 'synthetic-test-key';
  expect(apiKey).toBeTruthy();
  const baseURL = liveNine ? process.env.LOKR_NINE_TEST_URL! : provider === 'openrouter' ? 'https://openrouter.ai/api/v1' : provider === '9router' ? 'https://9router.example/v1' : 'https://provider.example/v1';
  const model = provider === '9router' ? 'cx/gpt-6-luna' : 'baidu/ernie-5.5-flash-preview:free';
  let providerCalls = 0;
  let savedModel = '';
  let keySentToServer = false;
  let savedDraft: Record<string, unknown> | undefined;
  page.on('request', request => {
    if (new URL(request.url()).hostname === '127.0.0.1' &&
      `${request.url()} ${JSON.stringify(request.headers())} ${request.postData() ?? ''}`.includes(apiKey!)) keySentToServer = true;
  });
  await page.route('**/api/**', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.fulfill({ status: 500, json: { detail: 'Unexpected API request in isolated test' } })
    : route.continue());
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/resumes**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith(`/versions/${versionId}`)) return route.fulfill({ json: version });
    if (path.endsWith(`/versions/${otherVersion.id}`)) return route.fulfill({ json: otherVersion });
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: [version, otherVersion] } });
    return route.fulfill({ json: { data: [{ id: resumeId, label: 'Synthetic CV', createdAt: timestamp, updatedAt: timestamp }], page: { nextCursor: null } } });
  });
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [{ id: jobId, title: 'Engineer', company: 'Example Corp', description: job, sourceUrl: '' }] } }));
  await page.route('**/api/v1/ai-connections', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/codex', route => route.fulfill({ json: { state: 'unavailable', message: 'Runner not configured in this isolated test.' } }));
  await page.route('**/api/v1/ai-match-tasks', route => route.fulfill({ json: { data: !live && provider === 'custom' ? [{
    id: 'match_synthetic_1', jobId, resumeId, resumeVersionId: versionId, jobTitle: 'Engineer', jobCompany: 'Example Corp',
    resumeLabel: 'Synthetic CV', resumeVersion: 1, model: 'synthetic-model', status: 'completed', score: 25,
    result: { criteria: [{ requirement: 'build TypeScript services', status: 'partial', evidence: 'Built TypeScript services' }, { requirement: 'support data migrations', status: 'not_found', evidence: '' }] },
    failureCode: null, createdAt: timestamp, completedAt: timestamp, failedAt: null,
  }] : [] } }));
  await page.route('**/api/v1/tailored-cvs**', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: new URL(route.request().url()).pathname.endsWith('/draft_synthetic_1') ? savedDraft : { data: [] } });
    const body = route.request().postDataJSON();
    if (!live && provider === 'custom') expect(body).not.toHaveProperty('focus');
    if (body.model) savedModel = body.model;
    keySentToServer ||= JSON.stringify(body).includes(apiKey!);
    const blocks = route.request().method() === 'PATCH'
      ? body.blocks.map((block: { text: string; clearEvidence?: boolean; structure?: unknown }) => {
        const { clearEvidence, ...storedBlock } = block;
        const previous = (savedDraft?.blocks as { text: string; evidence: string | null }[] | undefined)?.find(item => item.text === block.text);
        return { ...storedBlock, evidence: clearEvidence ? null : previous?.evidence ?? null };
      })
      : body.blocks;
    savedDraft = { ...savedDraft, ...body, blocks, id: 'draft_synthetic_1', revision: 'revision_draft_1', reviewedAt: null, sourceText: cv, createdAt: timestamp };
    return route.fulfill({ status: route.request().method() === 'PATCH' ? 200 : 201, json: savedDraft });
  });
  if (!live) await page.route(`${baseURL}/chat/completions`, route => {
    const requestInput = JSON.parse(route.request().postDataJSON().messages[1].content);
    if ('steering' in requestInput) {
      expect(requestInput.steering).toBe('Shorter');
      expect(requestInput.block).toBe('Built services.');
      return route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ text: 'Built TypeScript services.' }) } }] } });
    }
    providerCalls++;
    expect(route.request().postDataJSON().response_format.type).toBe(provider === '9router' ? 'json_object' : 'json_schema');
    if (provider === 'custom') {
      const input = JSON.parse(route.request().postDataJSON().messages[1].content);
      expect(input.user_confirmed_focus).toEqual([{ claim: 'Built TypeScript backend services', original_job_requirement: 'build TypeScript services' }, { claim: 'support data migrations', original_job_requirement: 'support data migrations' }]);
    }
    const paragraph = (text: string, evidence: string | null = null) => ({ kind: 'paragraph', text, evidence, company: null, role: null, source_date_quote: null, items: [] });
    const experience = (role: string, date: string, text: string) => ({ kind: 'experience', text: null, evidence: null, company: 'Example Labs', role, source_date_quote: date, items: role === 'Senior Engineer' ? [{ text: 'Built TypeScript services.', evidence: 'Built TypeScript services' }, { text: 'Worked at Example Labs.', evidence: 'Example Labs' }] : [{ text, evidence: 'Built TypeScript services' }] });
    const sections = [{ heading: null, kind: 'header', blocks: [paragraph('Synthetic Candidate', 'Synthetic Candidate')] }, ...(provider === 'custom' ? [
      { heading: 'Summary', kind: 'section', blocks: [paragraph('Built services.', 'Built TypeScript services')] },
      { heading: 'Experience', kind: 'experience', blocks: [experience('Senior Engineer', '2021 – 2026', 'Built services.'), experience('Engineer', '2019 – 2021', 'Maintained systems.')] },
      { heading: 'Education', kind: 'section', blocks: [paragraph('Example University'), paragraph('Bachelor of Science, 2012 – 2017')] },
      { heading: 'Skills', kind: 'section', blocks: [{ ...paragraph(''), kind: 'bullet_list', text: null, items: [{ text: 'Go', evidence: 'Go' }, { text: 'SQL, Data migrations', evidence: null }] }] },
      { heading: 'Projects', kind: 'section', blocks: [paragraph('Sample project')] },
    ] : [])];
    return route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ sections }) } }] } });
  });
  if (live) page.on('request', request => { if (request.url() === `${baseURL}/chat/completions`) providerCalls++; });
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Add connection' }).click();
  await page.getByLabel('Provider', { exact: true }).selectOption(provider);
  if (provider !== 'openrouter') await page.getByLabel('Base URL').fill(baseURL);
  await page.getByLabel('Connection name').fill(`${provider} synthetic`);
  await page.getByLabel('Model').fill(model);
  await page.getByLabel('API key').fill(apiKey!);
  await page.getByRole('button', { name: 'Save connection' }).click();
  await expect(page.getByText('Connection added. Activate it to use it for AI tasks.')).toBeVisible();
  await page.getByRole('button', { name: `Activate ${provider} synthetic` }).click();
  await expect(page.getByText('Connection activated.')).toBeVisible();
  expect((await page.getByRole('region', { name: 'AI providers' }).boundingBox())?.width).toBeGreaterThan(400);
  await page.screenshot({ path: `test-results/ai-connections-${provider}-${live ? 'live' : 'mock'}.png`, fullPage: true });
  await page.reload();
  await expect(page.getByText('Active connection:', { exact: false })).toContainText(`${provider} synthetic`);
  await expect(page.getByRole('region', { name: 'AI providers' })).toContainText(baseURL);
  await expect(page.getByRole('region', { name: 'AI providers' })).toContainText(model);
  await page.goto(`/#/jobs/${jobId}`);
  if (!live && provider === 'custom') {
    await page.getByText('Match details').click();
    await page.getByRole('button', { name: 'Toggle tailoring focus for build TypeScript services' }).click();
    await page.getByRole('button', { name: 'Toggle tailoring focus for support data migrations' }).click();
    await expect(page.getByRole('region', { name: 'Selected tailoring focus' })).toContainText('2/12');
    await expect(page.getByRole('button', { name: 'Toggle tailoring focus for build TypeScript services' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('heading', { name: 'CV match', exact: true }).scrollIntoViewIfNeeded();
    const position = await page.getByRole('region', { name: 'Selected tailoring focus' }).boundingBox();
    expect(position!.y + position!.height).toBeLessThanOrEqual(901);
    await expect(page.getByText('A job requirement is not CV evidence', { exact: false })).toBeVisible();
    await page.screenshot({ path: 'test-results/tailoring-focus-synthetic.png', fullPage: true });
  }
  await page.getByRole('button', { name: 'Create tailored draft' }).click();
  await expect(page.getByRole('button', { name: 'Generate draft' })).toBeEnabled();
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Before generating a draft:' })).toContainText('Choose a source CV.');
  expect(providerCalls).toBe(0);
  if (!live && provider === 'custom') {
    const requirements = await page.getByText('Selected job requirements', { exact: false }).boundingBox();
    const source = await page.getByRole('combobox', { name: /Source CV/ }).boundingBox();
    expect(requirements!.y).toBeLessThan(source!.y);
    await page.getByRole('button', { name: 'Generate draft' }).locator('..').locator('..').screenshot({ path: 'test-results/tailoring-form-validation-synthetic.png' });
  }
  await page.getByRole('combobox', { name: /Source CV/ }).selectOption(resumeId);
  if (!live && provider === 'custom') {
    await page.getByRole('combobox', { name: /Reviewed version/ }).selectOption(otherVersion.id);
    await expect(page.getByText('Choose the same reviewed CV version used for these matches, and remove requirements no longer present in this job description.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Generate draft' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Before generating a draft:' })).toContainText('Choose the same reviewed CV version');
    expect(providerCalls).toBe(0);
    await page.getByRole('combobox', { name: /Reviewed version/ }).selectOption(versionId);
  }
  await page.getByRole('combobox', { name: /Reviewed version/ }).selectOption(versionId);
  await expect(page.getByText(new RegExp(baseURL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeVisible();
  await expect(page.getByText(new RegExp(model.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeVisible();
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Before generating a draft:' })).toContainText('Agree to send the disclosed data');
  expect(providerCalls).toBe(0);
  await page.getByRole('checkbox', { name: /I agree to send this CV text/ }).check();
  if (!live && provider === 'custom') {
    await page.getByRole('button', { name: 'Generate draft' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Before generating a draft:' })).toContainText('Confirm that all selected tailoring points are true.');
    expect(providerCalls).toBe(0);
    await page.getByRole('checkbox', { name: /I confirm these tailoring points are true/ }).check();
    await expect(page.getByRole('button', { name: 'Generate draft' })).toBeEnabled();
  }
  if (!live && provider === 'custom') {
    await page.getByRole('button', { name: 'Toggle tailoring focus for support data migrations' }).click();
    await expect(page.getByRole('checkbox', { name: /I agree to send this CV text/ })).not.toBeChecked();
    await page.getByRole('button', { name: 'Toggle tailoring focus for support data migrations' }).click();
    await expect(page.getByRole('textbox', { name: 'Edit tailoring point: build TypeScript services' })).toBeHidden();
    await page.getByLabel('Edit tailoring point for build TypeScript services').click();
    const point = page.getByRole('textbox', { name: 'Edit tailoring point: build TypeScript services' });
    await point.fill('');
    await expect(page.getByRole('alert').filter({ hasText: 'cannot be blank' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /I agree to send this CV text/ })).toBeDisabled();
    await page.getByRole('button', { name: 'Generate draft' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Before generating a draft:' })).toContainText('Enter a tailoring point for every selected requirement.');
    expect(providerCalls).toBe(0);
    await point.fill('Built TypeScript backend services');
    await page.getByRole('button', { name: 'Reset to original' }).click();
    await expect(point).toHaveValue('build TypeScript services');
    await point.fill('Built TypeScript backend services');
    await page.screenshot({ path: 'test-results/tailoring-focus-edit-expanded.png', fullPage: true });
    await page.getByLabel('Edit tailoring point for build TypeScript services').click();
    await expect(point).toBeHidden();
    await expect(page.locator('summary').filter({ hasText: 'Built TypeScript backend services' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /I agree to send this CV text/ })).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: /I confirm these tailoring points are true/ })).not.toBeChecked();
    await page.getByRole('checkbox', { name: /I confirm these tailoring points are true/ }).check();
    await page.screenshot({ path: 'test-results/tailoring-edit-point-synthetic.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: 'test-results/tailoring-focus-mobile.png', fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('checkbox', { name: /I agree to send this CV text/ }).check();
  }
  if (provider === '9router') {
    await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('lokr.ai.connections.v1')!);
      const active = state.connections.find((connection: { id: string }) => connection.id === state.activeId);
      delete active.responseFormat;
      localStorage.setItem('lokr.ai.connections.v1', JSON.stringify(state));
    });
    await page.getByRole('button', { name: 'Generate draft' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Saved AI connections are invalid' })).toBeVisible();
    expect(providerCalls).toBe(0);
    await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('lokr.ai.connections.v1')!);
      const active = state.connections.find((connection: { id: string }) => connection.id === state.activeId);
      active.responseFormat = 'json_object';
      localStorage.setItem('lokr.ai.connections.v1', JSON.stringify(state));
    });
    await page.getByRole('button', { name: 'Cancel generation' }).click();
    await page.getByRole('button', { name: 'Create tailored draft' }).click();
    await page.getByRole('combobox', { name: /Source CV/ }).selectOption(resumeId);
    await page.getByRole('combobox', { name: /Reviewed version/ }).selectOption(versionId);
    await page.getByRole('checkbox', { name: /I agree to send this CV text/ }).check();
  }
  const providerResponse = page.waitForResponse(response => response.url() === `${baseURL}/chat/completions` && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeVisible({ timeout: 65000 });
  if (!live && provider === 'custom') {
    await page.getByRole('heading', { name: 'Tailored CV', exact: true }).evaluate(element => element.scrollIntoView({ block: 'start' }));
    const position = await page.getByRole('region', { name: 'Selected tailoring focus' }).boundingBox();
    expect(position!.y + position!.height).toBeLessThanOrEqual(0);
  }
  if (!live && provider !== 'custom') {
    const editor = page.getByRole('textbox', { name: 'Title' });
    const preview = page.frameLocator('iframe[title="Tailored CV preview"]');
    await editor.fill('# Synthetic Candidate\nsynthetic@example.test\n\n## Experience\n### Example Labs — Senior Engineer\n- Built **reliable systems**.\n### Example Labs — Engineer\n- Literal <script>unsafe</script>\n\n## Skills\n- Backend: Go, APIs');
    await expect(preview.locator('.resume-document')).toContainText('Built reliable systems.');
    await expect(preview.locator('.resume-document')).toContainText('Literal <script>unsafe</script>');
    await expect(preview.locator('script')).toHaveCount(0);
    await expect(preview.locator('.resume-entry-title')).toHaveCount(2);
    await expect(preview.locator('.resume-list strong').last()).toHaveText('Backend:');
    await expect(page.locator('iframe[title="Tailored CV preview"]')).toHaveCSS('width', '816px');
    await expect(preview.locator('.resume-document')).toHaveCSS('min-height', '1056px');
    const fitsPreview = async () => {
      const frame = await page.locator('iframe[title="Tailored CV preview"]').boundingBox();
      const box = await page.getByRole('region', { name: 'CV preview' }).boundingBox();
      return !!frame && !!box && Math.abs(frame.width - box.width) < 1;
    };
    await expect.poll(fitsPreview).toBe(true);
    await page.screenshot({ path: 'test-results/tailored-template-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(preview.locator('.resume-document')).toContainText('Built reliable systems.');
    await expect.poll(fitsPreview).toBe(true);
    await page.screenshot({ path: 'test-results/tailored-template-mobile.png', fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await editor.fill('Synthetic Candidate');
  }
  const response = await providerResponse;
  expect(response.status()).toBe(200);
  const body = await response.json();
  const sections = JSON.parse(body.choices[0].message.content).sections;
  console.log(`Provider HTTP ${response.status()}: ${JSON.stringify({ model: body.model ?? model, sections: sections.length })}`);
  expect(providerCalls).toBe(1);
  const savedResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/tailored-cvs' && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Save draft' }).click();
  const saved = await savedResponse;
  const savedBody = await saved.json();
  console.log(`Mock Lokr API HTTP ${saved.status()}: ${JSON.stringify({ id: savedBody.id, revision: savedBody.revision, firstBlock: savedBody.blocks[0] })}`);
  if (!live && provider === 'custom') expect(savedBody.blocks.find((block: { text: string }) => block.text.includes('Data migrations'))?.evidence).toBeNull();
  await expect(page.getByText('Draft saved. Review every claim before exporting.')).toBeVisible();
  if (!live && provider === 'custom') {
    for (const label of ['Title', 'Summary', 'Skills', 'Projects']) {
      await expect(page.getByRole('textbox', { name: label, exact: true })).toHaveCount(1);
    }
    await expect(page.getByRole('textbox', { name: /^Education/ })).toHaveCount(2);
    await expect(page.getByRole('textbox', { name: /^Education/ }).last()).not.toHaveValue(/2012/);
    await expect(page.getByText('Source date: 2012 – 2017')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Skills', exact: true })).toHaveValue('- Go\n- SQL, Data migrations');
    await expect(page.getByRole('group', { name: 'Work Experience' }).getByRole('textbox')).toHaveCount(2);
    const experienceBlocks = page.getByRole('group', { name: 'Work Experience' }).locator(':scope > li');
    const multi = experienceBlocks.first();
    const single = experienceBlocks.nth(1);
    await expect(multi.getByText('Needs confirmation: no verified source quote.')).toHaveCount(0);
    await expect(multi.getByText('View exact source quote')).toHaveCount(0);
    await expect(multi.getByText('View item source quotes')).toHaveCount(1);
    await multi.getByText('View item source quotes').click();
    await expect(multi.getByText('Item 1:', { exact: true }).locator('..')).toContainText('Built TypeScript services');
    await expect(multi.getByText('Item 2:', { exact: true }).locator('..')).toContainText('Example Labs');
    await expect(single.getByText('View exact source quote')).toHaveCount(0);
    await expect(single.getByText('View item source quotes')).toHaveCount(1);
    await single.getByText('View item source quotes').click();
    await expect(single.getByText('Built TypeScript services', { exact: false })).toHaveCount(1);
    const description = multi.getByRole('textbox');
    const originalDescription = await description.inputValue();
    await description.fill(`${originalDescription}\n- User edit.`);
    await expect(multi.getByText('Needs confirmation: no verified source quote.')).toBeVisible();
    await expect(multi.getByText('View item source quotes')).toHaveCount(0);
    await description.fill(originalDescription);
    await expect(multi.getByText('View item source quotes')).toHaveCount(1);
    await multi.getByText('View item source quotes').click();
    await multi.screenshot({ path: 'test-results/tailored-quotes-detail-synthetic.png' });
    await page.screenshot({ path: 'test-results/tailored-item-quotes-synthetic.png', fullPage: true });
    await expect(page.getByRole('group', { name: 'Work Experience' }).getByRole('textbox').first()).not.toHaveValue(/2021/);
    await expect(page.frameLocator('iframe[title="Tailored CV preview"]').locator('.resume-entry-title').first()).toHaveText('Example Labs — Senior Engineer');
    const dates = page.frameLocator('iframe[title="Tailored CV preview"]').locator('.resume-entry-date');
    await expect(dates).toHaveCount(3);
    for (const date of await dates.all()) {
      const aligned = await date.evaluate(element => {
        const parent = element.parentElement!.getBoundingClientRect();
        return parent.right - element.getBoundingClientRect().right < 2;
      });
      expect(aligned).toBe(true);
    }
    await expect(page.getByRole('group', { name: 'Work Experience' })).toContainText('2021 – 2026');
    await page.getByRole('button', { name: 'Preview CV' }).click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Download PDF' })).toBeDisabled();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await page.screenshot({ path: 'test-results/tailored-blocks-synthetic.png', fullPage: true });
    const completeDraft = savedDraft;
    savedDraft = { ...savedDraft, blocks: savedBody.blocks.map((block: { text: string; structure?: { blockKind: string; itemEvidence?: (string | null)[] } }) =>
      block.structure?.blockKind === 'experience' && block.structure.itemEvidence?.length === 2
        ? { ...block, evidence: null, structure: { ...block.structure, itemEvidence: [block.structure.itemEvidence[0], null] } } : block) };
    await page.getByRole('button', { name: 'Open draft' }).click();
    await expect(multi.getByText('Needs confirmation: one or more items have no verified source quote.')).toBeVisible();
    await multi.getByText('View item source quotes').click();
    await expect(multi.getByText('Item 2:', { exact: true }).locator('..')).toContainText('No verified source quote for this item.');
    savedDraft = completeDraft;
    await page.getByRole('button', { name: 'Open draft' }).click();
    const skills = page.getByRole('textbox', { name: 'Skills', exact: true });
    await skills.fill('- SQL\n- Go\n- Rust');
    await expect(page.frameLocator('iframe[title="Tailored CV preview"]').locator('.resume-list').last()).toContainText('Rust');
    await expect(page.getByText('Unsaved changes. Save before reviewing or downloading.')).toBeVisible();
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Draft saved. Review every claim before exporting.')).toBeVisible();
    await page.getByRole('button', { name: 'Open draft' }).click();
    await expect(skills).toHaveValue('- SQL\n- Go\n- Rust');
    const preview = page.frameLocator('iframe[title="Tailored CV preview"]').locator('.resume-document');
    await page.getByRole('button', { name: 'Hide block 2' }).click();
    await expect(page.getByRole('button', { name: 'Show block 2' })).toBeVisible();
    await page.getByRole('button', { name: 'Show block 2' }).locator('xpath=ancestor::li[1]').screenshot({ path: 'test-results/tailored-hidden-block-synthetic.png' });
    await expect(preview).not.toContainText('Summary');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await page.getByRole('button', { name: 'Open draft' }).click();
    await expect(page.getByRole('button', { name: 'Show block 2' })).toBeVisible();
    await expect(preview).not.toContainText('Summary');
    await page.getByRole('button', { name: 'Show block 2' }).click();
    await expect(preview).toContainText('Summary');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await page.getByRole('button', { name: 'Regenerate block 2' }).click();
    await page.getByRole('button', { name: 'Shorter', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Rewrite direction' })).toHaveValue('Shorter');
    await expect(page.getByRole('button', { name: 'Generate suggestion' })).toBeDisabled();
    await page.getByRole('checkbox', { name: /I agree to send this data to custom synthetic for this suggestion/ }).check();
    await page.getByRole('button', { name: 'Generate suggestion' }).click();
    await expect(page.getByRole('textbox', { name: 'Suggested rewrite' })).toHaveValue('Built TypeScript services.');
    await expect(page.getByRole('textbox', { name: 'Summary', exact: true })).toHaveValue('Built services.');
    await page.getByRole('textbox', { name: 'Summary', exact: true }).locator('xpath=ancestor::li[1]').screenshot({ path: 'test-results/tailored-rewrite-block-synthetic.png' });
    await page.screenshot({ path: 'test-results/tailored-rewrite-synthetic.png', fullPage: true });
    await page.getByRole('button', { name: 'Apply suggestion' }).click();
    await expect(page.getByRole('textbox', { name: 'Summary', exact: true })).toHaveValue('Built TypeScript services.');
    const patch = page.waitForRequest(request => request.method() === 'PATCH' && request.url().endsWith('/api/v1/tailored-cvs/draft_synthetic_1'));
    await page.getByRole('button', { name: 'Save draft' }).click();
    const sent = (await patch).postDataJSON();
    expect(sent.blocks.find((block: { text: string }) => block.text === 'Built TypeScript services.')?.clearEvidence).toBe(true);
    await expect(page.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  }
  expect(savedModel).toBe(model);
  expect(keySentToServer).toBe(false);
  await page.screenshot({ path: `test-results/custom-ai-${live ? 'live' : 'mock'}.png`, fullPage: true });
});

test('migrates legacy settings into named connections and switches activation explicitly', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('lokr.ai.openai.api-key', 'synthetic-openai-key');
    localStorage.setItem('lokr.ai.custom.connection', JSON.stringify({ baseURL: 'https://openrouter.ai/api/v1', model: 'vendor/model', apiKey: 'synthetic-router-key' }));
    localStorage.setItem('lokr.cli-provider', 'codex');
  });
  let keySentToServer = false;
  page.on('request', request => {
    if (new URL(request.url()).hostname === '127.0.0.1' &&
      `${request.url()} ${JSON.stringify(request.headers())} ${request.postData() ?? ''}`.includes('synthetic-')) keySentToServer = true;
  });
  await page.route('**/api/**', route => route.fulfill({ status: 500, json: { detail: 'Unexpected API request in isolated test' } }));
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/ai-connections', route => route.fulfill({ json: { data: [{ id: 'connection_1', kind: 'api', provider: 'openai', model: 'gpt-4.1', isDefault: true }] } }));
  await page.route('**/api/v1/codex', route => route.fulfill({ json: { state: 'unavailable', message: 'Runner unavailable.' } }));
  await page.goto('/#/settings');
  await expect(page.getByText('Active connection:', { exact: false })).toContainText('OpenRouter');
  for (const name of ['OpenRouter', 'OpenAI', 'Codex']) await expect(page.getByRole('heading', { level: 3, name })).toBeVisible();
  await expect(page.getByRole('region', { name: 'AI providers' })).toContainText('gpt-4.1');
  expect(await page.evaluate(() => ({
    legacyOpenAI: localStorage.getItem('lokr.ai.openai.api-key'),
    legacyCustom: localStorage.getItem('lokr.ai.custom.connection'),
    legacyCli: localStorage.getItem('lokr.cli-provider'),
  }))).toEqual({ legacyOpenAI: null, legacyCustom: null, legacyCli: null });
  await page.getByRole('button', { name: 'Activate OpenAI' }).click();
  await expect(page.getByText('Active connection:', { exact: false })).toContainText('OpenAI');
  await expect(page.locator('li').filter({ has: page.getByRole('heading', { name: 'OpenAI' }) }).getByText('Active', { exact: true })).toBeVisible();
  await expect(page.locator('li').filter({ has: page.getByRole('heading', { name: 'OpenRouter' }) }).getByText('Active', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lokr.ai.connections.v1')!).connections.map((item: { provider: string }) => item.provider))).toEqual(['openrouter', 'openai', 'codex']);
  expect(keySentToServer).toBe(false);
  await page.screenshot({ path: 'test-results/ai-connections-migrated.png', fullPage: true });
});

test('manages multiple BYOK and CLI connections browser-locally with edit, key masking, test, and delete', async ({ page }) => {
  let keySentToServer = false;
  const aiConnectionMethods: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.hostname === '127.0.0.1') {
      if (url.pathname === '/api/v1/ai-connections') aiConnectionMethods.push(request.method());
      if (`${request.url()} ${JSON.stringify(request.headers())} ${request.postData() ?? ''}`.includes('synthetic-')) keySentToServer = true;
    }
  });
  await page.route('**/api/**', route => route.fulfill({ status: 500, json: { detail: 'Unexpected API request in isolated test' } }));
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/ai-connections', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/codex', route => route.fulfill({ json: { state: 'unavailable', message: 'Runner unavailable.' } }));
  await page.route('https://api.openai.com/v1/models/gpt-4.1-mini', route => route.fulfill({ json: { id: 'gpt-4.1-mini' } }));
  await page.goto('/#/settings');
  await expect(page.getByText('No AI connections yet. Add a BYOK API or CLI connection.')).toBeVisible();
  await expect(page.getByText('No active connection. Activate one before running AI tasks.')).toBeVisible();

  await page.getByRole('button', { name: 'Add connection' }).click();
  await page.getByLabel('Provider', { exact: true }).selectOption('9router');
  await page.getByLabel('Connection name').fill('Router');
  await page.getByLabel('Base URL').fill('https://provider.example/v1');
  await page.getByLabel('Model').fill('cx/gpt-6-luna');
  const firstKey = page.getByLabel('API key');
  await expect(firstKey).not.toHaveAttribute('placeholder');
  await firstKey.fill('synthetic-original-key');
  await page.getByRole('button', { name: 'Save connection' }).click();
  await expect(page.getByText('Connection added. Activate it to use it for AI tasks.')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lokr.ai.connections.v1')!).activeId)).toBeNull();

  await page.getByRole('button', { name: 'Add connection' }).click();
  await page.getByLabel('Connection name').fill('Work OpenAI');
  await page.getByLabel('Model').fill('gpt-4.1-mini');
  await page.getByLabel('API key').fill('synthetic-openai-key');
  await page.getByRole('button', { name: 'Save connection' }).click();

  await page.getByRole('button', { name: 'Add connection' }).click();
  await page.getByLabel('Connection type').selectOption('cli');
  await page.getByLabel('Connection name').fill('Local Codex');
  await page.getByRole('button', { name: 'Save connection' }).click();
  await expect(page.getByText('Unavailable · Runner unavailable.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run checklist for Local Codex' })).toBeDisabled();

  await page.getByRole('button', { name: 'Activate Router' }).click();
  expect(await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('lokr.ai.connections.v1')!);
    return state.connections.find((item: { id: string }) => item.id === state.activeId).name;
  })).toBe('Router');
  await expect(page.locator('li').filter({ has: page.getByRole('heading', { name: 'Router' }) }).getByText('Active', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Edit Router' }).click();
  const maskedKey = page.getByLabel('API key');
  await expect(maskedKey).toHaveAttribute('placeholder', '••••••••••••');
  await expect(maskedKey).toHaveValue('');
  await expect(page.getByLabel('Provider', { exact: true })).toBeDisabled();
  await page.getByLabel('Connection name').fill('Renamed Router');
  await page.getByLabel('Model').fill('cx/another-model');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Connection updated.')).toBeVisible();
  const edited = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('lokr.ai.connections.v1')!);
    const active = state.connections.find((item: { id: string }) => item.id === state.activeId);
    return { name: active.name, apiKey: active.apiKey, model: active.model, activeId: state.activeId as string };
  });
  expect(edited).toMatchObject({ name: 'Renamed Router', apiKey: 'synthetic-original-key', model: 'cx/another-model' });
  expect(edited.activeId).toBeTruthy();
  await page.screenshot({ path: 'test-results/ai-connections-list.png', fullPage: true });

  await page.getByRole('button', { name: 'Edit Renamed Router' }).click();
  await page.getByLabel('API key').fill('synthetic-replacement-key');
  await page.getByRole('button', { name: 'Save changes' }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lokr.ai.connections.v1')!).connections.find((item: { name: string }) => item.name === 'Renamed Router').apiKey)).toBe('synthetic-replacement-key');

  await page.getByRole('button', { name: 'Test Work OpenAI' }).click();
  await expect(page.getByText('Connection test passed for Work OpenAI. No CV or job data was sent.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'AI providers' })).toContainText('Test passed in this browser');
  await page.screenshot({ path: 'test-results/saved-key-mask.png', fullPage: true });

  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Delete Renamed Router' }).click();
  await expect(page.getByText('Connection deleted.')).toBeVisible();
  await expect(page.getByText('No active connection. Activate one before running AI tasks.')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lokr.ai.connections.v1')!))).toMatchObject({ activeId: null });
  expect(keySentToServer).toBe(false);
  expect(aiConnectionMethods.every(method => method === 'GET')).toBe(true);
});

test('fails closed on corrupt saved connections and clears them from Settings', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lokr.ai.connections.v1', 'not-json'));
  await page.route('**/api/**', route => route.fulfill({ status: 500, json: { detail: 'Unexpected API request in isolated test' } }));
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/codex', route => route.fulfill({ json: { state: 'unavailable', message: 'Runner unavailable.' } }));
  await page.goto('/#/settings');
  await expect(page.getByRole('alert').filter({ hasText: 'Saved AI connections are invalid' })).toContainText('Clear them in Settings');
  await expect(page.getByRole('button', { name: 'Add connection' })).toHaveCount(0);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Clear saved AI connections' }).click();
  await expect(page.getByText('Saved AI connections cleared. Add a connection to use AI tasks again.')).toBeVisible();
  await expect(page.getByText('No AI connections yet. Add a BYOK API or CLI connection.')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lokr.ai.connections.v1')!))).toEqual({ activeId: null, connections: [] });
});
