// Press the real raise button after posting a blind, in a free tournament.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN' });
p.setDefaultTimeout(20000);
const live = '#g-actions .btn-fold:not([onclick*="armPreAction"]):visible';
try {
  await p.goto('http://127.0.0.1:8787/play');
  await p.fill('#nick', 'PokerLab-QA');
  await p.click('button[onclick="App.connect()"]');
  await p.fill('#cf-players', '2');
  await p.click('[data-skill="master"]');
  await p.click('.cf-create-btn');
  let checked = false;
  for (let i = 0; i < 12 && !checked; i++) {
    await p.locator(live + ', .winner-dismiss:visible').first().waitFor();
    if (await p.locator('.winner-dismiss:visible').count()) {
      await p.locator('.winner-dismiss:visible').first().click();
      await p.waitForTimeout(600);
      continue;
    }
    const before = await p.evaluate(() => ({ bet: PthState.seatData[PthState.myId].bet, min: window._minRaiseRel() }));
    if (before.bet > 0 && (await p.locator('#raise-amt').count())) {
      const amount = before.min + 120;
      await p.evaluate((n) => {
        document.getElementById('raise-amt').value = String(n);
        App.doRaise();
      }, amount);
      await p.waitForFunction(() => window._handlog.actions.some((a) => a.seat === 1 && a.handID === PthState.handNum && a.action === 'bets'));
      const total = await p.evaluate(() => window._handlog.actions.filter((a) => a.seat === 1 && a.handID === PthState.handNum && a.action === 'bets').at(-1).amount);
      assert.equal(total, before.bet + amount);
      console.log('PASS: added ' + amount + ' to ' + before.bet + ', the table recorded a raise to ' + total);
      checked = true;
    } else {
      await p.locator(live).first().click();
      await p.waitForTimeout(600);
    }
  }
  assert(checked, 'no raise opportunity was reached');
} finally {
  await browser.close();
}
