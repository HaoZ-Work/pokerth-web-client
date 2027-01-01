import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const url = 'http://127.0.0.1:8787';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const p = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
});
const events = [];
p.on('pageerror', (e) => events.push(e.message));
const shot = async (n) => {
  if (process.env.LAB_SHOTS) await p.screenshot({ path: process.env.LAB_SHOTS + n + '.png' });
};
try {
  await p.goto(url);
  await p.locator('#free-practice').click();
  await p.locator('#nick').fill('PokerLab-QA');
  await p.waitForTimeout(2400);
  await shot('signin');
  await p.locator('button[onclick="App.connect()"]').click();
  await p.locator('#lab-more').click();
  await p.locator('[data-preset="rapide"]').first().click();
  await p.locator('#cf-players').fill('2');
  await p.locator('[data-skill="pro"]').first().click();
  await p.route('**/api/hands', (route) => route.abort());
  await p.locator('.cf-create-btn').click();
  await p.locator('#g-actions .btn-fold').first().waitFor({ timeout: 20000 });
  await p.waitForTimeout(2100);
  await shot('table');
  for (let i = 0; i < 60; i++) {
    const btn = p.locator('#g-actions .btn-fold:visible,#g-actions .btn-check:visible').first();
    if (await btn.isVisible()) await btn.click({ timeout: 600 }).catch(() => {});
    if (await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('lab.pending.')))) break;
    await p.waitForTimeout(300);
  }
  const queued = await p.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith('lab.pending.')));
  assert.ok(queued, 'offline hand queued');
  const sid = await p.evaluate(() => window._handlog.sessionId);
  const game = await p.evaluate(() => window._handlog._curGame.uniqueGameID);
  const file = p.waitForEvent('download', { timeout: 12000 });
  await p.evaluate(() => window._exportPdb('session'));
  const download = await file;
  const response = p.waitForResponse((r) => r.url() === url + '/api/hands' && r.status() === 200, {
    timeout: 15000,
  });
  await p.unroute('**/api/hands');
  await p.goto(url);
  await response;
  await p.waitForFunction(() => !Object.keys(localStorage).some((k) => k.startsWith('lab.pending.')));
  await p.goto(url + '/?' + new URLSearchParams({ session: sid, game }));
  await p.locator('.entry').first().click();
  await p.locator('#record h3').first().waitFor();
  assert.match(await p.locator('#record').innerText(), /机器人配置/);
  assert.match(await p.locator('#record').innerText(), /大盲 50/);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
  await shot('phone');
  await p.locator('#close').click();
  await p
    .locator('#file')
    .setInputFiles({
      name: 'training.pdb',
      mimeType: 'application/octet-stream',
      buffer: await (await import('node:fs/promises')).readFile(await download.path()),
    });
  await p.waitForFunction(
    () => /新增 0 手，重复或未完成 [1-9]/.test(document.querySelector('#notice').textContent),
    {},
    { timeout: 10000 },
  );
  await p.locator('#view-hands [data-open=filters]').click();
  await p.locator('#size').selectOption('6');
  assert.equal(await p.locator('.entry').count(), 0);
  await p.locator('#size').selectOption('0');
  await p.locator('#filters [data-close]').click();
  await p.locator('.entry').first().waitFor();
  await p.setViewportSize({ width: 1320, height: 950 });
  await shot('desktop2');
  assert.deepEqual(events, []);
  console.log('PASS: bot training, durable queue, retry, reload, review, duplicate PDB, filters');
} finally {
  await browser.close();
}
