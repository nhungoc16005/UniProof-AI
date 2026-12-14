// Chạy từ workflow.integration trên dữ liệu giả khi ACTIVITY_BROWSER=1.
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
module.exports = async function activityBrowser({ base, term, admin, staff, student, jwt, activity }) {
  const db = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(db.hostname) && db.pathname.endsWith('_test'));
  const { chromium } = require('playwright-core');
  const root = path.resolve(__dirname, '../../web');
  const { createServer } = await import(
    pathToFileURL(path.join(root, 'node_modules/vite/dist/node/index.js')).href
  );
  const cwd = process.cwd();
  process.chdir(root);
  const vite = await createServer({
    root,
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, proxy: { '/api': base } },
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify('/api') },
  });
  let browser, page;
  try {
    await vite.listen();
    const origin = new URL(vite.resolvedUrls.local[0]).origin;
    browser = await chromium.launch({
      executablePath: process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      headless: true,
    });
    async function login(user, route) {
      if (page) await page.close();
      page = await browser.newPage();
      page.setDefaultTimeout(8000);
      await page.route('**/*', (r) =>
        new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
      );
      page.on('pageerror', (e) => console.error('Browser', e.message));
      await page.addInitScript(
        ({ token, term }) => {
          localStorage.setItem('edupoint_auth_token', token);
          localStorage.setItem('edupoint_active_term', JSON.stringify(term));
        },
        { token: jwt.sign({ sub: user.id }), term },
      );
      await page.goto(origin + route + '?termId=' + term.id);
    }
    async function roster() {
      await page.locator('tr').filter({ hasText: activity.name }).getByText('Chi tiết').click();
      await page.getByRole('button', { name: 'Danh sách tham gia', exact: true }).click();
    }
    await login(admin, '/admin/activities');
    await roster();
    await page.getByLabel('Danh sách MSSV').fill(student.studentCode + ' ' + student.studentCode);
    await page.getByRole('button', { name: 'Xem trước', exact: true }).click();
    await page.getByText('Trùng trong danh sách', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Lưu nháp (1)' }).click();
    await page.getByRole('button', { name: 'Xác nhận tất cả bản nháp (1)' }).click();
    await page.getByText('Đã xác nhận 1/1', { exact: false }).waitFor();
    await login(staff, '/officer/activities');
    await roster();
    await page.getByText(student.studentCode, { exact: false }).first().waitFor();
    assert.equal(await page.getByRole('button', { name: /Xác nhận tất cả/ }).count(), 0);
    await login(student, '/student/scores');
    await page.getByText(activity.name, { exact: false }).first().waitFor();
    console.log('Chrome OK: Admin, Khoa, sinh viên');
  } catch (error) {
    console.error(
      'Browser state',
      await page
        ?.locator('body')
        .innerText()
        .then((s) => s.slice(-2600))
        .catch(() => ''),
    );
    throw error;
  } finally {
    await browser?.close();
    await vite.close();
    process.chdir(cwd);
  }
};
