// Drive the actual UI. No deck changes or injected poker decisions.
// Use the isolated lab service by default. A deliberate DEV audit uses a
// reserved nickname that the journal excludes from ordinary statistics.
import { chromium } from 'playwright';
import pg from 'pg';
import os from 'node:os';
import assert from 'node:assert/strict';
const url = process.env.AUDIT_DEV_ORIGIN || 'http://127.0.0.1:8787';
const level = process.argv[2] || 'pro';
const n = 6;
const db = new pg.Client({
  host: os.homedir() + '/.local/share/poker-lab',
  port: 55486,
  user: 'pokerlab',
  database: process.env.AUDIT_DEV_ORIGIN ? 'poker' : 'poker_lab_test',
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const p = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
});
const shot = async (label) => {
  if (process.env.LAB_SHOTS) await p.screenshot({ path: process.env.LAB_SHOTS + label + '.png' });
};
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('response', (r) => {
  if (r.url().includes('/api/hands') && !r.ok()) console.warn('upload response', r.status());
});
try {
  await db.connect();
  await p.goto(url);
  await p.locator('#free-practice').click();
  await p.locator('#nick').fill('PokerLab-QA');
  await p.locator('button[onclick="App.connect()"]').click();
  await p.locator('#lab-more').click();
  await p.locator('#cf-mb0').check({ force: true });
  await p.locator('#cf-players').fill(String(n));
  await p.locator('#cf-stack').fill('1500');
  await p.locator('#cf-blind').fill('50');
  await p.locator('#cf-raise-every').fill('2');
  await p.locator('[data-skill="' + level + '"]').click();
  await p.locator('#lab-lineup').selectOption('mix');
  assert(await p.locator('#lab-roster').isVisible());
  await p.waitForTimeout(500);
  await shot('settings');
  const sid = await p.evaluate(() => {
    // Collect only the local cards, public cards, public bets and payouts.
    window.observed = [];
    const prior = window.pokerLab.observe;
    window.pokerLab.observe = (s, ev) => {
      prior(s, ev);
      if (ev.type === 'handStart')
        observed.push({
          num: ev.handNum,
          bb: ev.bb,
          hole: ev.holeByPlayer[s.meId].slice(),
          n: ev.seats.length,
          stacks: ev.seats.map((q) => [q.id, q.stack + s.table.h.committed[q.id]]),
          board: [],
          moves: [],
          payouts: [],
        });
      const x = observed.at(-1);
      if (ev.type === 'dealFlop') x.board.push(...ev.cards);
      if (ev.type === 'dealTurn' || ev.type === 'dealRiver') x.board.push(ev.card);
      if (ev.type === 'actionDone') x.moves.push([ev.playerId, ev.action, ev.paid, ev.totalStreetBet]);
      if (ev.type === 'showdown') x.payouts = ev.results.filter((q) => q.won).map((q) => [q.playerId, q.won]);
      if (ev.type === 'endOfHandHide') x.payouts = [[ev.playerId, ev.moneyWon]];
      if (ev.type === 'handComplete' || ev.type === 'gameOver')
        x.final = s.table.players.find((q) => q.id === s.meId).stack;
    };
    return window._handlog.sessionId;
  });
  console.log('audit', sid, level);
  await p.locator('.cf-create-btn').click();
  await p.locator('#s-game.active').waitFor();
  await p.waitForFunction(() => window.PokerOffline?.setSpeed);
  await p.evaluate(() => window.PokerOffline.setSpeed(10));
  const end = p.locator('#g-endgame-overlay');
  let clicked = 0;
  let confirmations = 0;
  const deadline = Date.now() + 180000;
  while (!(await end.isVisible()) && Date.now() < deadline) {
    const dismiss = p.locator('.winner-dismiss:visible');
    if (await dismiss.count()) {
      await p.waitForTimeout(380);
      const order = await p.evaluate(() => {
        const snap = window.PthState._handResultSnapshot;
        return [...document.querySelectorAll('.st-person')].map((el) => {
          const seat = Number(el.dataset.seat);
          const { folded, net } = snap[seat];
          return folded ? 2 : net > 0 ? 0 : 1;
        });
      });
      assert(order.length > 1);
      assert.deepEqual(order, [...order].sort(), 'winners, remaining contenders, then folds');
      await shot('settled');
      confirmations++;
      await dismiss
        .first()
        .click({ timeout: 500 })
        .catch(() => {});
    }
    const action = clicked === 0 ? '.btn-fold' : '.btn-check,.btn-call';
    const play = p
      .locator('#g-actions .btn-action:visible:enabled:not([onclick*="armPreAction"]):is(' + action + ')')
      .first();
    if (await play.count()) {
      if (!clicked) await shot('first');
      try {
        await play.click({ timeout: 850 });
        clicked++;
      } catch {}
    }
    await p.waitForTimeout(230);
  }
  await end.waitFor({ timeout: 3000 });
  assert(clicked > 0);
  const verified = p.locator('.archive-status[data-verified]');
  await verified.waitFor({ timeout: 18000 });
  const directReview = await verified.getAttribute('href');
  await p.waitForTimeout(900);
  await shot('result');
  const summary = await end.innerText();
  console.log('final screen', summary.slice(0, 200));
  await p.waitForFunction(() => !Object.keys(localStorage).some((k) => k.startsWith('lab.pending.')), null, {
    timeout: 16000,
  });
  const observed = await p.evaluate(() => window.observed);
  const local = await p.evaluate(async () => {
    const t = await window._handlogStore.loadAll();
    return { hands: t.hands.length, actions: t.actions.length };
  });
  const { rows } = await db.query(
    "SELECT * FROM training_hand WHERE session_key=$1 AND hero='PokerLab-QA' ORDER BY hand_no",
    [sid],
  );
  console.log('counts', observed.length, local, rows.length);
  assert.equal(rows.length, observed.length);
  assert.equal(confirmations, rows.length);
  assert.equal(
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lab.save.v1.')).length),
    0,
  );
  assert.equal(local.hands, rows.length);
  assert.equal(
    local.actions,
    rows.reduce((s, r) => s + r.record.actions.length, 0),
  );
  assert.equal(
    parseInt(await p.locator('.eg-stat-val').nth(1).innerText()),
    rows.filter((r) => Number(r.net) > 0).length,
  );
  const names = {
    fold: 'folds',
    call: 'calls',
    check: 'checks',
    allin: 'is all in with',
    bet: 'bets',
    raise: 'bets',
  };
  let decisions = 0,
    allMoves = 0;
  for (const [i, row] of rows.entries()) {
    const x = observed[i];
    const { meta, hand, actions } = row.record;
    assert.equal(new Date(meta.started).toISOString(), row.played_at.toISOString());
    assert(Date.parse(meta.ended) >= Date.parse(meta.started));
    assert(actions.every((a) => Number.isFinite(Date.parse(a.at))));
    const moves = actions.filter((a) => Object.values(names).includes(a.action));
    console.log(
      'hand',
      row.hand_no,
      'players',
      row.players,
      'BB',
      row.big_blind,
      'net',
      row.net,
      'actions',
      actions.length,
      'decisions',
      moves.length,
    );
    for (const [seat, stack] of x.stacks)
      assert.equal(hand['Seat_' + seat + '_Cash'], stack, 'seat ' + seat + ' stack on hand ' + x.num);
    assert.equal(x.num, i + 1);
    assert.equal(x.num, row.hand_no);
    assert.equal(row.big_blind, x.bb);
    assert.equal(row.players, x.n);
    assert.equal(meta.bots.length, n - 1);
    assert(meta.bots.every((b) => b.skill === level));
    assert.equal(new Set(meta.bots.map((b) => b.arch)).size, 5);
    assert.equal(meta.policy, level === 'pro' ? 'solver-v1' : 'master-v1');
    assert.deepEqual(
      meta.decisions.map((d) => d.seat),
      moves.filter((a) => a.seat !== 1).map((a) => a.seat),
    );
    assert(meta.decisions.every((d) => d.why));
    assert.deepEqual(
      hand.board.filter((v) => v != null),
      x.board,
    );
    assert.deepEqual([hand.Seat_1_Card_1, hand.Seat_1_Card_2], x.hole);
    assert.equal(hand.Seat_1_Cash, i ? observed[i - 1].final : 1500);
    assert.equal(Number(row.net), x.final - hand.Seat_1_Cash);
    assert.deepEqual(
      moves.map((a) => [a.seat, a.action, a.amount]),
      x.moves.map(([id, a, paid, total]) => [
        id,
        names[a],
        a === 'call' ? paid : ['fold', 'check'].includes(a) ? null : total,
      ]),
    );
    assert.deepEqual(
      actions
        .filter((a) => a.action.startsWith('wins') && a.action !== 'wins game')
        .map((a) => [a.seat, a.amount])
        .sort(),
      x.payouts.sort(),
    );
    const own = moves.filter((a) => a.seat === 1);
    assert(own.every((a) => a.ms >= 0 && a.at));
    allMoves += moves.length;
    decisions += own.length;
  }
  const last = rows.at(-1);
  assert(last.place >= 1 && last.place <= n);
  assert.equal(Number(await p.locator('.eg-stat-val').first().innerText()), rows.length);
  if (last.place > 1)
    assert.match(await p.locator('.eg-winner-name').innerText(), new RegExp(String(last.place)));
  assert.equal(
    Number((await p.locator('.eg-stat-val').nth(2).innerText()).replace(/\D/g, '')),
    observed.at(-1).final,
  );
  await p.goto(url + directReview);
  await p.waitForFunction(() => document.querySelector('#game').value !== '', null, { timeout: 5000 });
  assert.equal(await p.locator('#game').inputValue(), sid + ' / 1');
  await p.reload();
  await p.click('#view-hands [data-open=filters]');
  await p.selectOption('#hero', 'PokerLab-QA');
  await p.selectOption('#level', level);
  await p.selectOption('#game', sid + ' / 1');
  await p.click('#filters [data-close]');
  await p.click('#tabs a[href="#stats"]');
  await p.locator('#finishes:visible').waitFor();
  assert.equal(await p.locator('#stats b').first().innerText(), String(rows.length));
  assert.equal(
    await p.locator('#stats b').last().innerText(),
    ((rows.filter((r) => Number(r.net) > 0).length * 100) / rows.length).toFixed(1) + '%',
  );
  await shot('review');
  await p.click('[data-panel=panel-causes]');
  assert(await p.locator('#causes').isVisible());
  await p.click('#tabs a[href="#hands"]');
  await p.locator('.entry').first().click();
  await p.locator('#record h3').first().waitFor();
  assert.match(await p.locator('#record').innerText(), new RegExp('最终第 ' + last.place + ' 名'));
  assert.match(await p.locator('#record').innerText(), level === 'pro' ? /主力训练/ : /规则版/);
  assert(await p.locator('#record .finding').isVisible());
  await shot('record');
  assert.deepEqual(errors, []);
  console.log('PASS', { sid, level, place: last.place, hands: rows.length, allMoves, decisions });
} catch (e) {
  if (errors.length) console.log('Page errors', errors);
  await shot('failure');
  throw e;
} finally {
  await browser.close();
  await db.end();
}
