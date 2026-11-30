import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/e2e',
  timeout: 30_000,
  retries: 0,
  workers: 2,
  use: {
    baseURL: process.env.ECOBIKE_E2E_BASE_URL ?? 'http://127.0.0.1:5176',
    browserName: 'chromium',
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
});
