import { expect, test } from '@playwright/test';

const timestamp = '2026-01-01T00:00:00.000Z';
const resumeId = 'resume_synthetic_1';
const versionId = 'version_synthetic_1';
const jobId = 'job_synthetic_1';
const cv = 'Synthetic Candidate\nExperience: Built TypeScript services for Example Labs.\nEducation: BSc Computer Science, Example University.';
const job = 'Example Corp seeks an engineer to build TypeScript services and support data migrations.';
const version = {
  id: versionId, resumeId, version: 1,
  document: { filename: 'synthetic.pdf', mimeType: 'application/pdf', byteSize: 9, checksum: `sha256:${'a'.repeat(64)}`, uploadedAt: timestamp },
  extractionStatus: 'ready', reviewStatus: 'reviewed', extractionFailureCategory: null,
  content: { parsedText: cv, editedText: null, source: 'parsed', revision: 'revision_synthetic_1', reviewedAt: timestamp },
  createdAt: timestamp, updatedAt: timestamp,
};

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
    if (path.endsWith('/versions')) return route.fulfill({ json: { data: [version] } });
    return route.fulfill({ json: { data: [{ id: resumeId, label: 'Synthetic CV', createdAt: timestamp, updatedAt: timestamp }], page: { nextCursor: null } } });
  });
  await page.route('**/api/v1/jobs', route => route.fulfill({ json: { data: [{ id: jobId, title: 'Engineer', company: 'Example Corp', description: job, sourceUrl: '' }] } }));
  await page.route('**/api/v1/ai-connections', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/codex', route => route.fulfill({ json: { state: 'unavailable', message: 'Runner not configured in this isolated test.' } }));
  await page.route('**/api/v1/ai-match-tasks', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/tailored-cvs**', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: [] } });
    const body = route.request().postDataJSON();
    savedModel = body.model;
    keySentToServer ||= JSON.stringify(body).includes(apiKey!);
    return route.fulfill({ status: 201, json: { ...body, id: 'draft_synthetic_1', revision: 'revision_draft_1', reviewedAt: null, sourceText: cv, createdAt: timestamp } });
  });
  if (!live) await page.route(`${baseURL}/chat/completions`, route => {
    providerCalls++;
    expect(route.request().postDataJSON().response_format.type).toBe(provider === '9router' ? 'json_object' : 'json_schema');
    return route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ blocks: [{ text: 'Synthetic Candidate', evidence: 'Synthetic Candidate' }] }) } }] } });
  });
  if (live) page.on('request', request => { if (request.url() === `${baseURL}/chat/completions`) providerCalls++; });
  await page.goto('/#/settings');
  await page.getByLabel('AI provider', { exact: true }).selectOption(provider);
  if (provider !== 'openrouter') await page.getByLabel('Custom provider base URL').fill(baseURL);
  await page.getByLabel('Custom provider model').fill(model);
  await page.getByLabel('Custom provider API key').fill(apiKey!);
  await page.getByLabel('I understand and want to activate these custom provider settings.').check();
  await page.getByRole('button', { name: 'Save and activate' }).click();
  await expect(page.getByText('Custom provider activated in this browser. AI tasks will ask for consent before sending data.')).toBeVisible();
  expect((await page.getByRole('region', { name: 'AI provider (BYOK)' }).boundingBox())?.width).toBeGreaterThan(400);
  await page.screenshot({ path: `test-results/byok-${provider}-${live ? 'live' : 'mock'}.png`, fullPage: true });
  await page.reload();
  await expect(page.getByLabel('AI provider', { exact: true })).toHaveValue(provider);
  await page.getByLabel('AI provider', { exact: true }).selectOption(provider === 'openrouter' ? 'custom' : 'openrouter');
  await expect(page.getByText(`The existing provider at ${baseURL} remains active until you save these settings.`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear custom provider' })).toBeDisabled();
  if (provider === 'openrouter') await page.getByLabel('Custom provider base URL').fill('https://another.example/v1');
  await page.getByLabel('Custom provider model').fill(model);
  await page.getByLabel('I understand and want to activate these custom provider settings.').check();
  await page.getByRole('button', { name: 'Save and activate' }).click();
  await expect(page.getByText('Enter a valid API key.')).toBeVisible();
  await page.getByLabel('AI provider', { exact: true }).selectOption(provider);
  await page.goto(`/#/jobs/${jobId}`);
  await page.getByRole('button', { name: 'Create tailored draft' }).click();
  await page.getByRole('combobox', { name: /Source CV/ }).selectOption(resumeId);
  await page.getByRole('combobox', { name: /Reviewed version/ }).selectOption(versionId);
  await expect(page.getByText(new RegExp(baseURL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeVisible();
  await expect(page.getByText(new RegExp(model.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generate draft' })).toBeDisabled();
  expect(providerCalls).toBe(0);
  await page.getByRole('checkbox', { name: /I agree to send this CV text/ }).check();
  if (provider === '9router') {
    await page.evaluate(() => {
      const value = JSON.parse(localStorage.getItem('lokr.ai.custom.connection')!);
      delete value.responseFormat;
      localStorage.setItem('lokr.ai.custom.connection', JSON.stringify(value));
    });
    await page.getByRole('button', { name: 'Generate draft' }).click();
    await expect(page.getByText('AI provider settings changed. Review the destination and consent again.')).toBeVisible();
    expect(providerCalls).toBe(0);
    await page.evaluate(() => {
      const value = JSON.parse(localStorage.getItem('lokr.ai.custom.connection')!);
      value.responseFormat = 'json_object';
      localStorage.setItem('lokr.ai.custom.connection', JSON.stringify(value));
    });
    await page.getByRole('button', { name: 'Cancel generation' }).click();
    await page.getByRole('button', { name: 'Create tailored draft' }).click();
    await page.getByRole('combobox', { name: /Source CV/ }).selectOption(resumeId);
    await page.getByRole('combobox', { name: /Reviewed version/ }).selectOption(versionId);
    await page.getByRole('checkbox', { name: /I agree to send this CV text/ }).check();
  }
  const providerResponse = page.waitForResponse(response => response.url() === `${baseURL}/chat/completions` && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await expect(page.getByRole('textbox', { name: /Draft block 1/ })).toBeVisible({ timeout: 65000 });
  const response = await providerResponse;
  expect(response.status()).toBe(200);
  const body = await response.json();
  const blocks = JSON.parse(body.choices[0].message.content).blocks;
  console.log(`Provider HTTP ${response.status()}: ${JSON.stringify({ model: body.model ?? model, blocks: blocks.length })}`);
  expect(providerCalls).toBe(1);
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved. Review every claim before exporting.')).toBeVisible();
  expect(savedModel).toBe(model);
  expect(keySentToServer).toBe(false);
  await page.screenshot({ path: `test-results/custom-ai-${live ? 'live' : 'mock'}.png`, fullPage: true });
});

test('switches back to the saved OpenAI connection only after activation', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('lokr.ai.openai.api-key', 'synthetic-openai-key');
    localStorage.setItem('lokr.ai.custom.connection', JSON.stringify({ baseURL: 'https://openrouter.ai/api/v1', model: 'vendor/model', apiKey: 'synthetic-router-key' }));
  });
  await page.route('**/api/**', route => route.fulfill({ status: 500, json: { detail: 'Unexpected API request in isolated test' } }));
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/ai-connections', route => route.fulfill({ json: { data: [{ id: 'connection_1', kind: 'api', provider: 'openai', model: 'gpt-4.1-mini', isDefault: true }] } }));
  await page.route('**/api/v1/codex', route => route.fulfill({ json: { state: 'unavailable', message: 'Runner unavailable.' } }));
  await page.goto('/#/settings');
  await expect(page.getByLabel('AI provider', { exact: true })).toHaveValue('openrouter');
  await page.getByLabel('AI provider', { exact: true }).selectOption('openai');
  await expect(page.getByText('Another provider remains active until you save or activate OpenAI.')).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lokr.ai.custom.connection'))).not.toBeNull();
  await page.getByRole('button', { name: 'Use saved OpenAI connection' }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lokr.ai.custom.connection'))).toBeNull();
  await expect(page.getByText('OpenAI activated in this browser.')).toBeVisible();
});

test('shows a masked indicator only for a saved key and allows replacing or clearing it', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ status: 500, json: { detail: 'Unexpected API request in isolated test' } }));
  await page.route('**/api/auth/status', route => route.fulfill({ json: { initialized: true, authenticated: true } }));
  await page.route('**/api/v1/ai-connections', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/v1/resumes', route => route.fulfill({ json: { data: [], page: { nextCursor: null } } }));
  await page.route('**/api/v1/codex', route => route.fulfill({ json: { state: 'unavailable', message: 'Isolated test' } }));
  await page.goto('/#/settings');
  await page.getByLabel('AI provider', { exact: true }).selectOption('9router');
  const key = page.getByLabel('Custom provider API key');
  await expect(key).not.toHaveAttribute('placeholder');
  await page.getByLabel('Custom provider base URL').fill('https://provider.example/v1');
  await page.getByLabel('Custom provider model').fill('cx/gpt-6-luna');
  await key.fill('synthetic-original-key');
  await page.getByLabel('I understand and want to activate these custom provider settings.').check();
  await page.getByRole('button', { name: 'Save and activate' }).click();
  await expect(key).toHaveAttribute('placeholder', '••••••••••••');
  await expect(key).toHaveValue('');
  await page.reload();
  await expect(page.getByLabel('AI provider', { exact: true })).toHaveValue('9router');
  await expect(key).toHaveAttribute('placeholder', '••••••••••••');
  await page.screenshot({ path: 'test-results/saved-key-mask.png', fullPage: true });
  await page.getByLabel('Custom provider model').fill('cx/another-model');
  await page.getByLabel('I understand and want to activate these custom provider settings.').check();
  await page.getByRole('button', { name: 'Save and activate' }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lokr.ai.custom.connection')!).apiKey)).toBe('synthetic-original-key');
  await key.fill('synthetic-replacement-key');
  await page.getByLabel('I understand and want to activate these custom provider settings.').check();
  await page.getByRole('button', { name: 'Save and activate' }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lokr.ai.custom.connection')!).apiKey)).toBe('synthetic-replacement-key');
  await page.getByRole('button', { name: 'Clear custom provider' }).click();
  await expect(key).not.toHaveAttribute('placeholder');
  expect(await page.evaluate(() => localStorage.getItem('lokr.ai.custom.connection'))).toBeNull();
});
