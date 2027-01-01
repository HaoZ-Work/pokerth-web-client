import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { models, efforts, matchesCoach } from '../public/lab/coach-options.mjs';

// Explicit opt-in. A full run can make two billable requests on the QA fixture.
assert(process.env.PAID_COACH === '1', 'Set PAID_COACH=1 to run live provider tests');
const url = process.env.AUDIT_DEV_ORIGIN || 'http://127.0.0.1:8787';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const p = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
});
const errors = [],
  calls = [];
p.on('pageerror', (err) => errors.push(err.message));
p.on('request', (r) => {
  if (r.url().includes('/api/coach/')) calls.push(r.postDataJSON());
});
const shot = async (n) => {
  if (process.env.LAB_SHOTS) await p.screenshot({ path: process.env.LAB_SHOTS + n + '.png' });
};
const astra = 'gpt-6.3-astra',
  opus = 'claude-opus-5-6';
const first = process.env.REVERSE_COACH ? opus : astra;
const second = first === astra ? opus : astra;
async function review(selector, model, effort, name) {
  const panel = p.locator(selector);
  const modelSelect = panel.locator('[name=model]');
  const effortSelect = panel.locator('[name=effort]');
  const status = panel.locator('[role=status]');
  const button = panel.locator('button');
  const results = panel.locator('.coach-body b');
  const before = calls.length;
  assert.equal(await p.inputValue('#hero'), 'PokerLab-QA');
  assert.equal(await modelSelect.inputValue(), before ? first : astra);
  assert.equal(await effortSelect.inputValue(), 'high');
  await modelSelect.selectOption(model);
  await effortSelect.selectOption(effort);
  assert((await status.innerText()).includes(models[model].provider));
  await panel.locator('.coach-settings').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(name + '-before');
  assert.equal(calls.length, before);
  const route = name === 'session' ? /\/api\/coach\/session\/\d+$/ : /\/api\/coach\/\d+$/;
  const response = p.waitForResponse(route, { timeout: 195000 });
  await button.click();
  const res = await response;
  assert.equal(res.status(), 200, model + ' ' + effort + ' HTTP ' + res.status());
  assert(matchesCoach(await res.json(), { model, effort }));
  await results.first().waitFor();
  assert.equal(await results.count(), 3);
  assert((await status.innerText()).includes(models[model].label));
  assert((await status.innerText()).includes('思考强度' + efforts[effort]));
  await panel.locator('.coach-settings').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(name);
  assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  assert.deepEqual(calls.slice(before), [{ model, effort }]);
  await modelSelect.selectOption(model === astra ? opus : astra);
  assert.equal(await results.count(), 0);
  assert(await button.isVisible());
  await modelSelect.selectOption(model);
  assert.equal(await results.count(), 3);
  await effortSelect.selectOption(effort === 'high' ? 'max' : 'high');
  assert.equal(await results.count(), 0);
  await effortSelect.selectOption(effort);
  assert.equal(await results.count(), 3);
  assert.equal(calls.length, before + 1);
  console.log('PASS', name, model, effort, 'separate results without extra requests');
}
try {
  await p.goto(url + '/#hands');
  await p.click('#view-hands [data-open=filters]');
  await p.selectOption('#hero', 'PokerLab-QA');
  if (process.env.GAME) await p.selectOption('#game', process.env.GAME);
  await p.click('#filters [data-close]');
  if (process.env.GAME) {
    await p.click('#session-open');
    await review('#session-coach', first, 'high', 'session');
    await p.click('#session-dialog [data-close]');
  }
  await p.locator('.entry').first().click();
  await review('#record .coach', second, 'max', 'hand');
  await p.click('#close');
  await p.locator('.entry').first().click();
  await p.locator('#record .coach-body b').first().waitFor();
  assert.equal(await p.inputValue('#record [name=model]'), second);
  assert.equal(await p.inputValue('#record [name=effort]'), 'max');
  assert.equal(calls.length, process.env.GAME ? 2 : 1);
  assert.deepEqual(errors, []);
  console.log('PASS: cached response and remembered model and effort');
} finally {
  await browser.close();
}
