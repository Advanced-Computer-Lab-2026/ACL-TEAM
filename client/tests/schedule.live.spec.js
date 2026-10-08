import { test, expect } from '@playwright/test';

// Explicit opt-in test file: requires the running seeded API, never modifies data.
for (const [role, path, email] of [
  ['Normal Student', 'normal-student', 'rana.khaled@student.guc.edu.eg'],
  ['Advising Student', 'advising-student', 'mariam.sherif@student.guc.edu.eg'],
]) {
  test(`${role}: live API data and a single-page schedule PDF`, async ({ page }, testInfo) => {
    const response = await fetch(`${process.env.SCHEDULE_QA_API || 'http://localhost:5000/api'}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: process.env.SCHEDULE_QA_PASSWORD || 'Password123!' }),
    });
    expect(response.status).toBe(200);
    const account = await response.json();
    await page.addInitScript(({ user, token }) => {
      localStorage.setItem('user', JSON.stringify(user));
      localStorage.setItem('token', token);
      window.__printCalls = 0;
      window.print = () => { window.__printCalls += 1; };
    }, account);
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
    await page.goto(`/${path}/schedule`);
    await expect(page.locator('.schedule-overview')).toBeVisible();
    await expect(page.locator('.schedule-session').first()).toBeVisible();
    await page.getByRole('button', { name: 'Print schedule' }).click();
    expect(await page.evaluate(() => window.__printCalls)).toBe(1);
    const pdf = await page.pdf({ path: testInfo.outputPath('live-schedule.pdf'), preferCSSPageSize: true, printBackground: true });
    expect((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length).toBe(1);
    await page.emulateMedia({ media: 'print' });
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await expect(page.locator('.schedule-course-section')).toBeHidden();
    await expect(page.locator('.sidebar')).toBeHidden();
    await page.locator('.schedule-print-view').screenshot({ path: testInfo.outputPath('live-print-layout.png') });
  });
}
