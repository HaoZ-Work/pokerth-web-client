import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const url = process.env.AUDIT_DEV_ORIGIN || 'http://127.0.0.1:8787';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const p = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
});
p.setDefaultTimeout(9000);
const errors = [];
p.on('pageerror', (err) => errors.push(err.message));
const shot = async (n) => {
  if (process.env.LAB_SHOTS) await p.screenshot({ path: process.env.LAB_SHOTS + n + '.png' });
};
try {
  await p.goto(url);
  await p.click('#tabs a[href="#stats"]');
  await p.click('#view-stats [data-open=filters]');
  await p.selectOption('#hero', 'PokerLab-QA');
  await p.click('#filters [data-close]');
  await p.selectOption('#period', 'hour');
  await p.locator('#timeline svg').waitFor();
  console.log(await p.locator('#timeline p').innerText());
  await shot('trend');
  await p.click('#tabs a[href="#drill"]');
  await p.selectOption('#depth', '20');
  assert.equal(await p.locator('#matrix button').count(), 169);
  await p.click('[data-panel=range]');
  await p.getByRole('button', { name: 'A9s', exact: true }).click();
  await p.click('#commit');
  assert.match(await p.locator('#verdict').innerText(), /判断正确/);
  await p.click('[data-panel=range]');
  await p.click('#toggle');
  await shot('matrix');
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
  await p.selectOption('#side', 'SB');
  await p.selectOption('#depth', '5');
  await p.getByRole('button', { name: 'AA', exact: true }).click();
  await p.click('#fold');
  assert.match(await p.locator('#verdict').innerText(), /全押/);
  await p.setViewportSize({ width: 1280, height: 910 });
  await shot('matrixpc');
  assert.deepEqual(errors, []);
  console.log('PASS: timeline and interactive EV grids across mobile and desktop');
} finally {
  await browser.close();
}
