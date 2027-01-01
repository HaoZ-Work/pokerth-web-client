// Leave a free game, a cash table and a tournament halfway, on a phone.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const origin = 'http://127.0.0.1:8787';
const hero = 'QuitQA' + Date.now().toString(36);
const account = origin + '/?hero=' + hero;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN' });
const page = await context.newPage();
page.setDefaultTimeout(20000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = async (n) => {
  if (process.env.LAB_SHOTS) await page.screenshot({ path: process.env.LAB_SHOTS + 'quit-' + n + '.png', animations: 'disabled' });
};
const live = '#g-actions .btn-fold:not([onclick*="armPreAction"]):visible';
const post = (path, data) => context.request.post(origin + '/api/bankroll' + path, { headers: { Origin: origin }, data });
const ledger = async () => (await context.request.get(origin + '/api/bankroll?hero=' + hero)).json();
const press = (name) => page.locator('#lab-quit').getByRole('button', { name, exact: true }).click();
const saves = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lab.save.')).length);
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= 390);
const start = async (kind) => {
  await page.goto(account);
  await page.locator('#bank-sitting-form').getByText(kind === 'cash' ? '现金桌' : '锦标赛', { exact: true }).click();
  await shot('plan-' + kind);
  assert(await fits());
  await page.getByRole('button', { name: '开始训练' }).click();
  await page.waitForFunction(() => window.PthState?.handNum === 1);
};
try {
  // Free practice: one summary, the players, the style and the start button.
  await page.goto(origin + '/play');
  await page.fill('#nick', hero);
  await page.click('button[onclick="App.connect()"]');
  await page.locator('#lab-setup').waitFor();
  assert.match(await page.locator('#lab-setup').innerText(), /3,000 筹码，盲注 10\/20 起，每 10 手小涨一级/);
  for (const id of ['#cf-stack', '#cf-raise-every', '#cf-timeout', '#cf-name', '#cf-skill-pills']) assert(!(await page.isVisible(id)), id);
  assert.equal(await page.inputValue('#cf-players'), '8');
  await page.waitForTimeout(500);
  await shot('form');
  assert(await fits());
  await page.click('#lab-more');
  assert(await page.isVisible('#cf-raise-every'));
  await shot('form-all');
  await page.click('#lab-more');
  await page.click('.cf-create-btn');
  await page.waitForFunction(() => window.PthState?.handNum === 1);
  assert.deepEqual(await page.evaluate(() => {
    const { cfg, players } = window.pokerLab.cashContext().server;
    return [cfg.startMoney, cfg.smallBlind, cfg.raiseEvery, cfg.manualBlinds.slice(0, 3), cfg.manualBlinds.length, players.length];
  }), [3000, 10, 10, [15, 20, 30], 17, 8]);
  await page.waitForTimeout(500);
  await page.click('#lab-pause');
  await shot('free');
  await press('继续打');
  await page.evaluate(() => window.App.confirmLeaveGame());
  await press('结束这场');
  await page.waitForURL(origin + '/');
  assert.equal(await saves(), 0);

  // Cash: fold and leave with what is left.
  assert.equal((await post('', { hero })).status(), 200);
  await start('cash');
  let s = (await ledger()).sitting;
  assert.deepEqual([s.kind, s.players, s.small_blind, s.buy_in, s.stop_loss], ['cash', 8, 10, 3000, 500]);
  await page.waitForTimeout(700);
  await page.click('#lab-pause');
  assert.match(await page.locator('#lab-quit').innerText(), /带回 [\d,]+ 筹码，本次盈亏/);
  await shot('cash');
  await press('弃牌并离桌');
  await page.waitForURL(account);
  let a = await ledger();
  assert.equal(a.sitting, null);
  assert.equal(a.history[0].close_reason, 'left');
  assert.equal(a.history[0].hands, 1);
  assert([0, -10, -20].includes(a.history[0].result), String(a.history[0].result));
  assert.equal(await saves(), 0);

  // Cash: change your mind, then leave after the hand. An opponent leaves too.
  await start('cash');
  await page.click('#lab-pause');
  await press('打完这手再离桌');
  assert.equal(await page.locator('#lab-pause').innerText(), '打完就走');
  await page.click('#lab-pause');
  await press('继续打');
  assert.equal(await page.locator('#lab-pause').innerText(), '退出');
  const before = await page.evaluate(() => {
    const { server } = window.pokerLab.cashContext();
    server.table.players[3].until = 1;
    // The seat is taken again after the next hand.
    const rng = server.rng;
    server._turnover = ((turn) => function () {
      this.rng = () => 0.25;
      turn.call(this);
      this.rng = rng;
      const p = this.table.players[3];
      if (!p.in) p.back = this.table.handNum + 1;
    })(server._turnover);
    return server.players.map((p) => p.name);
  });
  const fold = async () => {
    await page.locator(live + ', .settle').first().waitFor();
    if (!(await page.isVisible('.settle'))) await page.locator(live).first().click();
    // Seven opponents may still play all four streets at the normal pace.
    await page.locator('.settle').waitFor({ timeout: 75000 });
  };
  await fold();
  await page.locator('.winner-dismiss').click();
  await page.locator('#app-toast').waitFor();
  const text = await page.locator('#app-toast').innerText();
  assert(/离桌$/.test(text) && !/坐下/.test(text), text);
  await page.waitForFunction(() => window.PthState.handNum === 2);
  await page.waitForTimeout(500);
  await shot('turnover');
  const note = await page.locator('#app-toast').boundingBox(), actions = await page.locator('#g-actions').boundingBox();
  assert(note.y + note.height < actions.y, 'the notice must not cover the action buttons');
  const names = () => page.evaluate(() => window.pokerLab.cashContext().server.players.map((p) => p.name));
  const ghost = () => page.evaluate(() => [window.PthState.seatData[4].gone, document.querySelectorAll('.seat-ghost').length]);
  const vacant = await names();
  assert.deepEqual(vacant, before.map((n, i) => (i === 3 ? '空位' : n)));
  assert.deepEqual(await ghost(), [true, 1]);
  // The empty seat survives saving.
  await page.click('#lab-pause');
  await press('保存，下次继续');
  await page.waitForURL(account);
  await page.locator('#bank-current a.go').click();
  await page.waitForFunction(() => window.PthState?.handNum === 2 && window.pokerLab.cashContext().server);
  assert.deepEqual(await page.evaluate(() => window.pokerLab.cashContext().server.players.map((p) => p.name)), vacant);
  await page.waitForTimeout(500);
  assert.deepEqual(await ghost(), [true, 1]);
  await shot('vacant');
  // Somebody sits down for the third hand.
  await page.evaluate(() => { window.pokerLab.cashContext().server.table.players[3].back = 2; });
  await fold();
  assert.equal(await page.locator('.st-person').count(), 7);
  await page.locator('.winner-dismiss').click();
  await page.waitForFunction(() => window.PthState.handNum === 3);
  assert.match(await page.locator('#app-toast').innerText(), /坐下/);
  await page.waitForTimeout(500);
  const after = await names();
  assert(after[3] !== '空位' && after[3] !== before[3]);
  assert.deepEqual(await ghost(), [false, 0]);
  await shot('joined');
  await page.click('#lab-pause');
  await press('打完这手再离桌');
  await page.locator(live + ', #bank-plan:visible').first().waitFor();
  if (await page.isVisible(live)) await page.locator(live).first().click();
  await page.waitForURL(account, { timeout: 75000 });
  a = await ledger();
  assert.deepEqual([a.sitting, a.history[0].close_reason, a.history[0].hands], [null, 'left', 3]);
  // Each hand is archived with the names that played it.
  const overview = await (await context.request.get(origin + '/api/overview')).json();
  const rows = overview.filter((h) => Number(h.sitting_id) === a.history[0].id);
  assert.equal(rows.length, 3);
  for (const h of rows) {
    const { players } = await (await context.request.get(origin + '/api/hands/' + h.id)).json();
    assert.equal(players.find((p) => p.seat === 4)?.player, [before[3], undefined, after[3]][h.num - 1], 'hand ' + h.num);
    assert.equal(h.n, h.num === 2 ? 7 : 8);
  }
  await shot('account');

  // Tournament: leaving forfeits the entry.
  await start('sng');
  await page.click('#lab-pause');
  assert.match(await page.locator('#lab-quit').innerText(), /报名费 3,000 不退/);
  await shot('sng');
  await press('退赛');
  await page.waitForURL(account);
  await page.locator('#tabs a[href="#account"]').click();
  await page.getByText('中途退赛').waitFor();
  a = await ledger();
  assert.deepEqual([a.sitting, a.history[0].close_reason, a.history[0].result], [null, 'forced', -3000]);
  assert.equal(await saves(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS: standard setup, quit free practice, cash table and tournament, a seat emptied and taken again');
} finally {
  await shot('last').catch(() => {});
  await browser.close();
}
