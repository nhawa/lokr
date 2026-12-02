import { expect, test } from '@playwright/test';

test('setup gates the workspace, validates confirmation, and signs out', async ({ page }) => {
  let initialized = false;
  let authenticated = false;
  let setupRequests = 0;
  await page.route('**/api/auth/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/status')) return route.fulfill({ json: { initialized, authenticated } });
    if (path.endsWith('/setup')) {
      setupRequests++;
      expect(route.request().postDataJSON()).toEqual({ password: 'a strong test password' });
      initialized = authenticated = true;
    } else if (path.endsWith('/logout')) authenticated = false;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Overview' })).toHaveCount(0);
  await page.getByLabel('Password', { exact: true }).fill('a strong test password');
  await page.getByLabel('Confirm password').fill('different password');
  await page.getByRole('button', { name: 'Create password' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Passwords do not match');
  expect(setupRequests).toBe(0);
  await page.getByLabel('Confirm password').fill('a strong test password');
  await page.getByRole('button', { name: 'Create password' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to Lokr' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Overview' })).toHaveCount(0);
  await expect(page.getByLabel('Password')).toBeEmpty();
});

test('login reports an incorrect password without opening the workspace', async ({ page }) => {
  let authenticated = false;
  await page.route('**/api/auth/**', async route => {
    if (route.request().url().endsWith('/status')) return route.fulfill({ json: { initialized: true, authenticated } });
    if (route.request().postDataJSON().password === 'correct password') {
      authenticated = true;
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ status: 401, json: { error: 'unauthorized' } });
  });
  await page.goto('/');
  await page.getByLabel('Password').fill('wrong password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Check your password');
  await expect(page.getByRole('heading', { name: 'Overview' })).toHaveCount(0);
  await page.getByLabel('Password').fill('correct password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
});

test('status errors fail closed and can be retried', async ({ page }) => {
  let available = false;
  await page.route('**/api/auth/status', route => available
    ? route.fulfill({ json: { initialized: true, authenticated: false } })
    : route.fulfill({ status: 503 }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Unable to check your session' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Overview' })).toHaveCount(0);
  available = true;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to Lokr' })).toBeVisible();
});
