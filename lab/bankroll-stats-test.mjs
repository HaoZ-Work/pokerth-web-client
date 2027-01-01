import assert from 'node:assert/strict';
import { bankrollStats, interval } from './bankroll-stats.mjs';

const account = { opening: 1000, opened_at: 'open' };
const buy = (amount, equity_before) => ({ amount, equity_before });
const hand = (hand_no, net, vpip = false, pfr = false, big_blind = 10) =>
  ({ hand_no, played_at: hand_no, net, big_blind, vpip, pfr });
const cash = (hands, extra) => ({ kind: 'cash', small_blind: 5, stop_loss: 100, closed_at: 'end',
  close_reason: 'left', buys: [buy(50, 1000)], hands, ...extra });
const sng = (prize, close_reason) => ({ kind: 'sng', small_blind: 10, opened_at: 'buy', closed_at: 'pay',
  close_reason, buys: [buy(100, 1100)], hands: [hand(1, -30)], prize });
const stats = bankrollStats(account, [
  cash([hand(1, 200, true, true), hand(2, -100, true)]),
  cash([hand(1, -100), hand(2, -200), hand(3, 250, true, true)], { buys: [buy(60, 1100), buy(30, 800)] }),
  sng(400, 'finished'),
  cash([hand(1, -120)]),
  sng(null, 'forced'),
  { ...sng(null, null), closed_at: null },
]);
assert.equal(stats.equity, 1030);
assert.equal(stats.peak, 1350);
assert.equal(stats.drawdown, 320);
assert.equal(stats.maxDrawdown, 400);
assert.equal(stats.drawdownPct, 320 / 1350);
assert.equal(stats.maxDrawdownPct, 400 / 1200);
assert.equal(stats.largestLossPct, 200 / 1000);
assert.deepEqual(stats.curve.map((p) => p.equity), [1000, 1200, 1100, 1000, 800, 1050, 950, 1350, 1230, 1130, 1030]);
assert.deepEqual(stats.discipline, { stops: 2, leftAtStop: 1, afterStopHands: 2, afterStopNet: 50,
  rebuys: 1, rebuyAmount: 30, overFive: 4 });
assert.deepEqual(stats.history.map((s) => s.result), [100, -50, 300, -120, -100, -100]);
assert.equal(stats.history[1].stack, 40);
assert.equal(stats.skill.hands, 6);
assert.equal(stats.skill.rate, -700 / 6);
assert(stats.skill.low < 0 && stats.skill.high > 0);
assert.equal(stats.after.win.n, 2);
assert.equal(stats.after.win.pfr, (1 / 3) / 2);
assert.equal(stats.after.loss.n, 3);
assert.equal(stats.after.loss.blind, 10);
assert.deepEqual(interval([]), { hands: 0, rate: null, low: null, high: null });
assert.deepEqual(interval([0.1]), { hands: 1, rate: 10, low: null, high: null });
assert.deepEqual(interval([2, 2, 2]), { hands: 3, rate: 200, low: 200, high: 200 });
console.log('PASS: equity curve, drawdowns, discipline, losing/winning comparisons and intervals');
