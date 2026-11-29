import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  workers: 4,
  reporter: [['list']],
  use: {
    baseURL: process.env.AIDH_SERVICE_DEONGAME_URL ?? 'http://localhost:8080',
    viewport: { width: 1366, height: 900 },
    trace: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } } }],
});
