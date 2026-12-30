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
} finally {
  await browser.close();
}
