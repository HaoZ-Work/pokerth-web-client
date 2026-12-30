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
p.on('pageerror', (err) => console.log('pageError', err.message));
p.on('response', (r) => {
  if (r.url().includes('/coach/')) console.log('Coach', r.status());
});
const shot = async (n) => {
  if (process.env.LAB_SHOTS) await p.screenshot({ path: process.env.LAB_SHOTS + n + '.png' });
};
try {
  await p.goto(url);
  await p.selectOption('#hero', 'PokerLab-QA');
  if (process.env.GAME) {
    await p.selectOption('#game', process.env.GAME);
    await p.click('#session-coach button');
    await p.waitForSelector('#session-coach .coach-body b', { timeout: 61000 });
    console.log('session AI', (await p.locator('#session-coach').innerText()).slice(0, 320));
    await shot('sessionAI');
  }
  await p.locator('.entry').first().click();
  await p.locator('#record .coach button').waitFor();
  await shot('math');
  await p.click('#record .coach button');
  await p.waitForFunction(
    () =>
      !document.querySelector('#record .coach button')?.disabled ||
      document.querySelector('#record .coach button')?.hidden,
    null,
    { timeout: 65000 },
  );
  console.log((await p.locator('#record .coach').innerText()).slice(0, 440));
  await shot('coach');
  assert.equal(await p.locator('#record .coach-body b').count(), 3);
  await p.click('#close');
  await p.locator('.entry').first().click();
  await p.locator('#record .coach-body b').first().waitFor();
  console.log('PASS: cached response');
} finally {
  await browser.close();
}
