// Duplicate cash deals: compare equal style mixes and rotate both policies.
import assert from 'node:assert/strict';
import { OfflineTable, ACT } from '../../public/modules/offline/engine.mjs';
import { decide } from '../../public/modules/offline/bots.mjs';
import { styles } from '../../public/modules/offline/master.mjs';
import { interval } from '../bankroll-stats.mjs';

const [groups = 500, seats = 6, seed = 710000] = process.argv.slice(2).map(Number);
assert([6, 8].includes(seats) && Number.isSafeInteger(seed) && Number.isSafeInteger(groups) && groups > 1);
const roster = Object.keys(styles);
const bb = 20;
const stack = 150 * bb;
const newCounts = () => ({ hands: 0, vpip: 0, pfr: 0, three: 0, threeOpp: 0 });
const policies = Object.fromEntries(['cash', 'classic'].map((name) =>
  [name, Object.fromEntries(roster.map((arch) => [arch, newCounts()]))]));
function random(a) {
  return () => {
    let t = (a = (a + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rates = [];
for (let i = 0; i < groups; i++) {
  let group = 0;
  for (let shift = 0; shift < seats; shift++) {
    const queue = [];
    const ps = Array.from({ length: seats }, (_, j) => {
      const slot = (j + shift) % seats;
      return { id: j + 1, isBot: true, cash: slot < seats / 2, stack,
        bot: { skill: 'master', arch: roster[(i + slot % (seats / 2)) % roster.length],
          rng: random((seed + i) * 359 + j * 821) } };
    });
    const table = new OfflineTable({ players: ps, cash: true, smallBlind: bb / 2,
      rng: random(seed + i), onEvent: (e) => queue.push(e) });
    table.nextHand();
    let done = false;
    for (const e of queue) {
      if (e.type === 'turn') {
        const p = ps[e.playerId - 1];
        const d = decide({ ...e, cash: p.cash }, p.bot);
        const l = e.legal;
        if (d.action === ACT.RAISE) {
          assert(l.canRaise && d.amountTo <= l.maxRaiseTo && d.amountTo >= Math.min(l.minRaiseTo, l.maxRaiseTo));
        } else assert({ check: l.canCheck, call: l.canCall, fold: l.canFold }[d.action]);
        if (l.street === 'preflop' && l.canRaise && l.callAmt > 0 &&
          e.publicLine.filter((a) => a.kind === 'bet').length === 1) {
          const counts = policies[p.cash ? 'cash' : 'classic'][p.bot.arch];
          counts.threeOpp++;
          counts.three += Number(d.action === ACT.RAISE);
        }
        assert(table.act(p.id, d.action, d.amountTo));
      }
      if (e.type === 'handComplete') done = true;
    }
    assert(done);
    assert.equal(ps.reduce((n, p) => n + p.stack, 0), seats * stack);
    for (const p of ps) {
      const counts = policies[p.cash ? 'cash' : 'classic'][p.bot.arch];
      counts.hands++;
      counts.vpip += Number(table.h.lines[p.id].entered);
      counts.pfr += Number(table.h.lines[p.id].opened);
      if (p.cash) group += (p.stack - stack) / bb;
    }
  }
  rates.push(group / (seats * seats / 2));
}
const { rate, low, high } = interval(rates);
console.log(JSON.stringify({ groups, seats, seed, hands: groups * seats, rate, low, high, policies }));
