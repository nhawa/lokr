import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests', timeout: 30000, workers: 1, reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4174', channel: 'chrome', viewport: { width: 1440, height: 900 }, screenshot: 'only-on-failure' },
  webServer: { command: 'pnpm exec next dev --webpack --hostname 127.0.0.1 --port 4174', url: 'http://127.0.0.1:4174', reuseExistingServer: false, timeout: 60000, gracefulShutdown: { signal: 'SIGTERM', timeout: 1000 } },
});
