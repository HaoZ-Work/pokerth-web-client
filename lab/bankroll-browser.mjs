import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import os from 'node:os';
import pg from 'pg';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const origin = 'http://127.0.0.1:8787';
const hero = 'PokerLab-QA';
const account = origin + '/?hero=' + hero;
const shots = process.env.LAB_SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN',
});
if (process.env.LAB_TEST_HTTP_LOCK)
  await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
const errors = [];
let page;
async function tab() {
  page = await context.newPage();
  page.setDefaultTimeout(18000);
  page.on('pageerror', (err) => errors.push(err.message));
  return page;
}
const shot = async (label) => {
  if (shots) await page.screenshot({ animations: 'disabled', path: join(shots, 'bankroll-' + label + '.png') });
};
const post = (path, data) => context.request.post(origin + '/api/bankroll' + path,
  { headers: { Origin: origin }, data });
const ledger = async () => (await context.request.get(origin + '/api/bankroll?hero=' + hero)).json();
const live = '#g-actions .btn-fold:not([onclick*="armPreAction"]):visible';
const game = () => page.evaluate(() => {
  const s = window.PthState, log = window._handlog;
  return { num: s.handNum, hole: s.myCards, stack: s.seatData[s.myId].money, pot: s.pot,
    sid: log.sessionId, stacks: log._curHand && [log._curHand.Seat_1_Cash, log._curHand.Seat_2_Cash] };
});
async function fromAccount() {
  await page.locator('#bank-current a.go').click();
  await page.waitForURL(/sitting=\d+/);
}
async function archiveCount(id, count) {
  await page.waitForFunction(async ({ id, count }) => {
    const data = await (await fetch('/api/bankroll?sitting=' + id)).json();
    return data.history.find((s) => s.id === id)?.hands === count;
  }, { id, count });
}

try {
  let before = await ledger();
  if (before.sitting) {
    // A previous interrupted QA run has no save in this new browser context.
    assert.equal((await post('/sittings/' + before.sitting.id + '/close', { hands: 0, forced: true })).status(), 200);
  }
  // Every run spends about 3,500. Replace the QA account before it runs dry.
  before = await ledger();
  if (before.account && before.equity < 4000) {
    const db = new pg.Client({ host: os.homedir() + '/.local/share/poker-lab', port: 55486, user: 'pokerlab',
      database: 'poker_lab_test' });
    await db.connect();
    await db.query('UPDATE bankroll SET closed_at=now(),review=$2 WHERE hero=$1 AND closed_at IS NULL',
      [hero, '自动验收账户的筹码快用完了，封存后重新开户。']);
    await db.end();
    before = await ledger();
    assert.equal(before.account, null);
  }
  await tab();
  await page.goto(account);
  if (!before.account) {
    await page.getByRole('button', { name: '开立账户' }).click();
    await page.locator('#bank-equity').filter({ hasText: '60,000' }).waitFor();
  }
  const plan = page.locator('#bank-sitting-form');
  await shot('simple');
  // The defaults are ready, and the whole page fits the screen without scrolling.
  assert.deepEqual(await plan.evaluate(({ elements: f }) =>
    [f.kind.value, f.small_blind.value, f.players.value, f.buy_in.value, f.stop_loss.value]), ['cash', '10', '8', '150', '500']);
  for (const view of ['account', 'hands', 'stats', 'drill', 'play']) {
    await page.locator('#tabs a[href="#' + view + '"]').click();
    await page.locator('#view-' + view).waitFor();
    assert.equal(await page.locator('.view:visible').count(), 1);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= 390 &&
      document.documentElement.scrollHeight <= innerHeight), view);
  }
  await page.goto(origin + '/lab/bankroll.html?hero=' + hero);
  await page.waitForURL(account);
  await plan.getByText('5/10', { exact: true }).click();
  await plan.locator('[name=players]').selectOption('2');
  await plan.locator('[name=buy_in]').selectOption('50');
  await plan.locator('[name=stop_loss]').fill('5');
  await shot('plan');
  await plan.getByRole('button', { name: '开始训练' }).click();
  await page.waitForSelector(live);
  const sitting = (await ledger()).sitting.id;
  const first = await game();
  assert.equal(first.num, 1);
  assert.equal(first.stack, 495);
  // The opponent brings its own amount, 20 to 330 big blinds of 10.
  assert.equal(first.stacks[0], 500);
  assert(first.stacks[1] >= 200 && first.stacks[1] <= 3300, String(first.stacks));
  const duplicate = await context.newPage();
  await duplicate.goto(page.url());
  await duplicate.getByText('这桌已在另一个标签页打开。').waitFor();
  await duplicate.close();
  await page.evaluate(() => window.App.closeTable());
  await page.getByRole('button', { name: '保存，下次继续' }).click();
  await page.waitForURL(account);
  await page.close();
  await tab();
  await page.goto(account);
  await fromAccount();
  await page.waitForSelector(live);
  assert.deepEqual(await game(), first);
  await page.click(live);
  await page.locator('.st-stop').waitFor();
  assert.match(await page.locator('.st-stop').innerText(), /已亏 5，到了你定的止损线 5。走不走，你来定/);
  // A reminder only: the main button still continues.
  assert.equal(await page.locator('.winner-dismiss').innerText(), '继续 ▶');
  assert(await page.getByRole('button', { name: '继续 ▶' }).isVisible());
  assert.match(await page.locator('.st-account').innerText(), /桌上筹码\s*495/);
  assert.equal(await page.locator('.st-lines').getByText(/出局|筹码第/).count(), 0);
  await archiveCount(sitting, 1);
  await shot('stop');
  await page.getByRole('button', { name: '保存退出' }).click();
  await page.waitForURL(account);
  await fromAccount();
  await page.locator('.st-stop').waitFor();

  // Arrange only the next virtual deal. The bot has AA and the hero has 82o.
  await page.evaluate(() => {
    const { server } = window.pokerLab.cashContext();
    // Make sure the bot can take the whole stack.
    const bot = server.table.players[1];
    bot.stack = Math.max(bot.stack, 1500);
    const prefix = [12, 25, 6, 13, 27, 44, 9, 19, 36];
    const wanted = [...Array.from({ length: 52 }, (_, i) => i).filter((i) => !prefix.includes(i)),
      ...prefix.slice().reverse()];
    const deck = Array.from({ length: 52 }, (_, i) => i);
    let at = 51;
    server.table.rng = () => {
      const index = deck.indexOf(wanted[at]);
      const value = (index + 0.5) / (at + 1);
      [deck[index], deck[at]] = [deck[at], deck[index]];
      at--;
      return value;
    };
    server.cfg.guiSpeed = 11;
  });
  await page.getByRole('button', { name: '继续 ▶' }).click();
  await page.waitForFunction(() => window.PthState.handNum === 2);
  await page.waitForSelector(live);
  await page.locator('#g-actions .btn-allin:not(.btn-show):not([onclick*="armPreAction"]):visible').click();
  const result = page.locator('.st-account');
  await result.waitFor();
  assert.match(await result.innerText(), /桌上筹码\s*0/);
  // One reminder is enough. Later hands only colour the limit.
  assert(!(await page.locator('.st-stop').isVisible()));
  assert(await page.locator('.st-account dd.reached').isVisible());
  assert.equal(await page.getByRole('button', { name: '继续 ▶' }).count(), 0);
  await archiveCount(sitting, 2);
  await page.getByRole('button', { name: '保存退出' }).click();
  await page.waitForURL(account);
  await fromAccount();
  await result.waitFor();
  assert.match(await result.innerText(), /桌上筹码\s*0/);
  await shot('zero');
  await page.getByRole('button', { name: '补码', exact: true }).click();
  await page.getByRole('spinbutton', { name: '补码金额' }).fill('500');
  const accept = page.getByRole('button', { name: '确认补码' });
  await page.route('**/buys', (route) => route.abort());
  await accept.click();
  await page.getByText('暂时无法连接，请联网后重试。').waitFor();
  assert.match(await result.innerText(), /桌上筹码\s*0/);
  await page.unroute('**/buys');
  await accept.click();
  await page.getByText('已补码，继续后开始下一手。').waitFor();
  assert.match(await result.innerText(), /桌上筹码\s*500/);
  await shot('rebuy');
  await page.locator('#st-leave').click();
  await page.waitForURL(account);
  await page.locator('#bank-plan').waitFor();
  assert.equal((await ledger()).sitting, null);
  assert.equal(await page.locator('[name=stop_loss]').inputValue(), '5');
  await page.locator('#tabs a[href="#account"]').click();
  await shot('account');
  for (const b of (await ledger()).sealed.slice(0, 1)) {
    const old = page.locator('#bank-reviews details').first();
    await old.locator('summary').click();
    assert.match(await old.locator('summary').innerText(), /封存净值/);
    assert.equal(await old.locator('.bank-review').innerText(), b.review);
  }
  await page.locator('#bank-history a').first().click();
  await page.waitForURL(/mode=cash/);
  await page.locator('#list .entry').first().waitFor();
  assert.equal(await page.locator('#mode').inputValue(), 'cash');
  assert.equal(await page.locator('#list .entry').count(), 2);

  await page.goto(account);
  const sngPlan = page.locator('#bank-sitting-form');
  await sngPlan.getByText('锦标赛', { exact: true }).click();
  await sngPlan.locator('[name=players]').selectOption('6');
  await sngPlan.getByRole('button', { name: '开始训练' }).click();
  await page.waitForFunction(() => window.PthState?.handNum === 1);
  const sng = (await ledger()).sitting;
  assert.equal(sng.kind, 'sng');
  assert.equal(sng.players, 6);
  assert.deepEqual(await page.evaluate(() => {
    const { server } = window.pokerLab.cashContext();
    return [server.cfg.startMoney, server.cfg.smallBlind, server.cfg.raiseEvery, server.players.length,
      server.players.slice(1).every((p) => p.skill === 'pro')];
  }), [3000, 10, 10, 6, true]);
  await shot('sng');
  await page.close();
  const other = await browser.newPage();
  await other.goto(origin + '/play?go=train&sitting=' + sng.id);
  await other.getByText('这台浏览器没有这桌的存档。', { exact: false }).waitFor();
  await other.getByRole('link', { name: '返回账户' }).click();
  await other.waitForURL(account);
  other.once('dialog', async (dialog) => {
    assert.match(dialog.message(), /报名费不会退回，也不会发放奖金/);
    await dialog.accept();
  });
  await other.getByRole('button', { name: '强制结束' }).click();
  await other.locator('#bank-plan').waitFor();
  await other.close();
  assert.equal((await ledger()).history[0].close_reason, 'forced');
  assert.deepEqual(errors, []);
  console.log('PASS: phone bankroll, protected save, stop notice, zero-stack resume, rebuy retry, cash out, filtered journal, SNG');
} finally {
  if (!page?.isClosed()) await shot('last').catch(() => {});
  await browser.close();
}
