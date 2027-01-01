import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const p = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
});
try {
  await p.goto((process.env.AUDIT_DEV_ORIGIN || 'http://127.0.0.1:8787') + '/play');
  await p.waitForFunction(() => window.pokerLab && window.evaluateBestHand);
  await p.waitForTimeout(2100);
  await p.evaluate(async () => {
    const { settlement } = await import('/lab/settlement.mjs');
    const overlay = document.querySelector('#g-winner-overlay');
    document.body.appendChild(overlay);
    window.getPlayerName = (pid) => ['', 'Hero', 'Will', 'Nora', 'Hannah', 'Sam', 'Greg', 'Tina', 'Bob'][pid];
    window.pokerLab.handTime = () => Date.now();
    const snap = {};
    for (const [j, net] of [-2000, 2744, -160, -144, -200, -80, -80, -80].entries()) {
      snap[j + 1] = {
        money: [634, 4744, 5205, 4343, 3360, 2438, 1950, 900][j],
        net,
        inHand: true,
        folded: j > 1,
      };
    }
    snap[2].card1 = 35;
    snap[2].card2 = 36;
    const state = {
      handNum: 24,
      myId: 1,
      smallBlind: 40,
      myCards: [51, 39],
      commCards: [4, 37, 34, 12, 38],
      _handResultSnapshot: snap,
    };
    window.advanced = 0;
    settlement(
      overlay,
      state,
      [
        { pid: 1, won: 634 },
        { pid: 2, won: 4744 },
      ],
      () => window.advanced++,
    );
  });
  await p.waitForTimeout(450);
  const win = await p.locator('.st-person.won').innerText();
  const me = await p.locator('.st-person.hero').innerText();
  console.log(win, me);
  assert.match(win, /皇家同花顺/);
  assert.match(win, /A K Q J 10/);
  assert.match(me, /A A A K 10/);
  assert.match(win, /2,744/);
  assert.match(me, /三条/);
  assert.match(me, /−2,000/);
  assert.equal(await p.locator('.st-person').count(), 8);
  assert.equal(await p.locator('.st-person.won').count(), 1);
  assert.equal(await p.locator('.st-person:not(.hero):not(.won) .pk').count(), 0);
  if (process.env.LAB_SHOTS) await p.screenshot({ path: process.env.LAB_SHOTS + 'sidepot.png' });
  await p.mouse.click(5, 5);
  assert.equal(await p.evaluate(() => window.advanced), 0);
  await p.click('.winner-dismiss');
  assert.equal(await p.evaluate(() => window.advanced), 1);
  // The hero wins while the last seat loses more than every folded player.
  await p.evaluate(async () => {
    const { settlement } = await import('/lab/settlement.mjs');
    const overlay = document.querySelector('#g-winner-overlay');
    const snap = Object.fromEntries(
      Array.from({ length: 8 }, (_, j) => [j + 1, { money: 3000, net: 0, folded: true, inHand: true }]),
    );
    snap[1] = { money: 4100, net: 1100, inHand: true };
    snap[2] = { money: 2900, net: -100, inHand: true, folded: true, card1: 2, card2: 3 };
    snap[8] = { money: 2000, net: -1000, inHand: true, card1: 51, card2: 39 };
    const state = {
      handNum: 25,
      myId: 1,
      smallBlind: 80,
      myCards: [35, 36],
      commCards: [4, 37, 34, 12, 38],
      _handResultSnapshot: snap,
    };
    settlement(overlay, state, [{ pid: 1, won: 2100 }], () => window.advanced++);
  });
  const people = p.locator('.st-person');
  assert.equal(await people.nth(0).getAttribute('data-seat'), '1');
  assert.equal(await people.nth(1).getAttribute('data-seat'), '8');
  assert.match(await people.nth(1).innerText(), /A A A K 10/);
  assert.match(await people.nth(1).innerText(), /−1,000/);
  assert.equal(await people.nth(1).locator('.pk').count(), 2);
  assert.equal(await p.locator('.st-person[data-seat="2"] .pk').count(), 0);
  assert(
    await people
      .nth(1)
      .evaluate((row) => row.getBoundingClientRect().bottom <= row.parentNode.getBoundingClientRect().bottom),
  );
  if (process.env.LAB_SHOTS) await p.screenshot({ path: process.env.LAB_SHOTS + 'heads-up.png' });
  console.log('PASS: both sides of the heads-up showdown above the folds');
} finally {
  await browser.close();
}
