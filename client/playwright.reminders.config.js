import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests', testMatch: 'advising-reminders.e2e.spec.js',
  globalTeardown: './tests/advising-reminders.teardown.js',
  timeout: 30000, workers: 1, fullyParallel: false, reporter: 'list',
  outputDir: 'test-results/reminders',
  use: { baseURL: 'http://127.0.0.1:5176', channel: process.env.SCHEDULE_QA_BROWSER || 'chrome',
    headless: true, viewport: { width: 1440, height: 1000 }, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: [
    { command: 'node ../server/tests/e2e/reminderServer.js', url: 'http://127.0.0.1:5002/api/health',
      reuseExistingServer: false, timeout: 120000 },
    { command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5176 --strictPort',
      url: 'http://127.0.0.1:5176', reuseExistingServer: false,
      env: { VITE_API_PROXY_TARGET: 'http://127.0.0.1:5002', VITE_API_BASE_URL: '/api' } },
  ],
});
