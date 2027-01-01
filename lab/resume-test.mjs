import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const url = process.env.AUDIT_DEV_ORIGIN || 'http://127.0.0.1:8787';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
});
let p;
const errors = [];
async function open() {
  p = await ctx.newPage();
  p.setDefaultTimeout(15500);
  p.on('pageerror', (err) => {
    errors.push(err.message);
    console.log('error', err.message);
  });
  p.on('dialog', async (d) => {
    console.log('dialog', d.message());
    await d.dismiss();
  });
  p.on('console', (m) => {
    if (m.text().includes('Capture failed')) console.log(m.text());
  });
  await p.goto(url);
}
const shot = async (n) => {
  if (process.env.LAB_SHOTS) await p.screenshot({ path: process.env.LAB_SHOTS + n + '.png' });
};
const live = '#g-actions .btn-fold:not([onclick*="armPreAction"]):visible';
const state = () =>
  p.evaluate(() => {
    const s = window.PthState;
    return {
      board: s.commCards,
      hole: s.myCards,
      hand: s.handNum,
      seat: s.turnPid,
      stack: s.seatData[s.myId].money,
      paid: s.seatData[s.myId].bet,
      pot: s.pot,
      highest: s.highestBet,
      sid: window._handlog.sessionId,
      game: window._handlog._curGame.uniqueGameID,
      moves: window._handlog.actions
        .filter((a) => a.handID === s.handNum)
        .map((a) => [a.action, a.seat, a.amount]),
    };
  });
async function reopen(selector) {
  await p.click(selector);
  if (selector === '#lab-pause') await p.getByRole('button', { name: '保存，下次继续' }).click();
  await p.waitForURL(url + '/');
  await p.close();
  await open();
  await p.locator('#saves a').first().waitFor();
  await shot('saves');
  await p.locator('#saves a').first().click();
}
try {
  await open();
  await p.click('#free-practice');
  await p.fill('#nick', 'PokerLab-QA');
  await p.click('button[onclick="App.connect()"]');
  await p.fill('#cf-players', '2');
  await p.click('#lab-more');
  await p.fill('#cf-raise-every', '2');
  await p.click('[data-skill="pro"]');
  assert.equal(await p.locator('[data-skill]').count(), 2);
  await p.waitForTimeout(500);
  await shot('options');
  await p.click('.cf-create-btn');
  await p.waitForSelector(live);
  await p.waitForTimeout(500);
  await shot('table');
  const first = await state();
  await reopen('#lab-pause');
  await p.waitForSelector(live);
  await p.waitForTimeout(500);
  await shot('restored');
  assert.deepEqual(await state(), first);
  console.log('first decision restored', first.sid);
  await p.click(live);
  await p.waitForSelector('.settle');
  await p.waitForTimeout(500);
  await shot('end');
  const settled = await p.locator('.st-lines').innerText();
  await p.waitForTimeout(12500);
  assert(await p.locator('.settle').isVisible());
  assert.equal((await state()).hand, 1);
  // The button at the end of a hand asks the same question.
  await p.click('.st-save');
  await p.getByRole('button', { name: '继续打' }).click();
  await p.click('.st-save');
  await reopen('#lab-quit button:has-text("保存")');
  await p.waitForSelector('.settle');
  assert.equal(await p.locator('.st-lines').innerText(), settled);
  console.log('settlement held 12.5s, reload OK');
  await p.click('.winner-dismiss');
  await p.waitForFunction(() => window.PthState.handNum === 2);
  await p.waitForTimeout(200);
  const action = '#g-actions .btn-action:visible:not([onclick*="armPreAction"]):is(.btn-call,.btn-check)';
  for (let i = 0; i < 50; i++) {
    if (await p.isVisible('.winner-dismiss')) await p.click('.winner-dismiss');
    if (await p.isVisible(action)) {
      if ((await state()).board[0] != null) break;
      await p.click(action);
    }
    await p.waitForTimeout(300);
  }
  await p.waitForSelector(live);
  const mid = await state();
  assert(mid.hand >= 2 && mid.board[0] != null);
  await reopen('#lab-pause');
  await p.waitForSelector(live);
  await p.waitForTimeout(450);
  await shot('flop');
  assert.deepEqual(await state(), mid);
  console.log('postflop restored', mid.hand);
  for (let i = 0; i < 100 && !(await p.isVisible('.settle')); i++) {
    if (await p.isVisible(action))
      await p
        .locator(action)
        .first()
        .click({ timeout: 750 })
        .catch(() => {});
    await p.waitForTimeout(300);
  }
  await p.waitForSelector('.settle');
  await p.waitForTimeout(800);
  await shot('post');
  console.log(await p.locator('.settle').innerText());
  await p.waitForFunction(() => !Object.keys(localStorage).some((k) => k.startsWith('lab.pending.')));
  const data = await (
    await p.request.get(url + '/api/archive?session=' + first.sid + '&game=' + first.game)
  ).json();
  assert.equal(data.length, mid.hand);
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    data.map((d) => [d.hand_no, d.events]),
  );
} finally {
  await shot('last');
  await browser.close();
}
