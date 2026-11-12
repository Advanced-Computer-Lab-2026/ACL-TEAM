import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', testMatch: 'pending-work.e2e.spec.js', workers: 1, fullyParallel: false,
  globalTeardown: './tests/pending-work.teardown.js', timeout: 30000, reporter: 'list',
  outputDir: 'test-results/pending-work',
  use: { baseURL: 'http://127.0.0.1:5177', channel: process.env.SCHEDULE_QA_BROWSER || 'chrome', headless: true,
    viewport: { width: 1440, height: 1000 }, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: [
    { command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5177 --strictPort', url: 'http://127.0.0.1:5177',
      reuseExistingServer: false, env: { VITE_API_PROXY_TARGET: 'http://127.0.0.1:5003', VITE_API_BASE_URL: '/api' } },
    { command: 'node ../server/tests/e2e/pendingWorkServer.js', url: 'http://127.0.0.1:5003/api/health', reuseExistingServer: false, timeout: 120000 },
  ],
});
