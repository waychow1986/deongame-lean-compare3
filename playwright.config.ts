import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 2,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.AIDH_SERVICE_DEONGAME_URL ?? 'http://localhost:8080',
    trace: 'retain-on-failure',
    viewport: { width: 1366, height: 768 },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
