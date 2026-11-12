import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', testMatch: 'schedule-history.e2e.spec.js', workers: 1, fullyParallel: false,
  globalTeardown: './tests/schedule-history.teardown.js', timeout: 45000, reporter: 'list',
  outputDir: 'test-results/schedule-history',
  use: { baseURL: 'http://127.0.0.1:5178', channel: process.env.SCHEDULE_QA_BROWSER || 'chrome', headless: true,
    viewport: { width: 1440, height: 1000 }, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: [
    { command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5178 --strictPort', url: 'http://127.0.0.1:5178',
      reuseExistingServer: false, env: { VITE_API_PROXY_TARGET: 'http://127.0.0.1:5004', VITE_API_BASE_URL: '/api' } },
    { command: 'node ../server/tests/e2e/scheduleHistoryServer.js', url: 'http://127.0.0.1:5004/api/health', reuseExistingServer: false, timeout: 120000 },
  ],
});
