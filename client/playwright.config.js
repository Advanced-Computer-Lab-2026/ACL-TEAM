import { defineConfig } from '@playwright/test';
export default defineConfig({
  testIgnore: ['**/advising-reminders.e2e.spec.js', '**/pending-work.e2e.spec.js'], // Disposable real backends/configs.
  testDir: './tests', timeout: 30000, fullyParallel: false, workers: 1, reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:5174', channel: process.env.SCHEDULE_QA_BROWSER || 'chrome', headless: true,
    viewport: { width: 1366, height: 768 }, screenshot: 'only-on-failure' },
  webServer: { command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5174 --strictPort',
    url: 'http://127.0.0.1:5174', reuseExistingServer: false, timeout: 30000 },
});
