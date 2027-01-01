// Cash preflop behaviour: believable frequencies, sensible reactions, and
// no free money for random re-raises. Seeds are fixed, so the result is stable.
import assert from 'node:assert/strict';
import { OfflineTable, ACT } from '../public/modules/offline/engine.mjs';
import { decide } from '../public/modules/offline/bots.mjs';
import { styles } from '../public/modules/offline/master.mjs';
import { seeded } from './eval/seeded.mjs';

const roster = Object.keys(styles);
const seats = 6;
// Deal until somebody opens, re-raise with the next seat and count the answers.
function answers({ size, arch, rethree, count = 1500, hole }) {
  const c = { n: 0, fold: 0, call: 0, raise: 0 };
  for (let i = 0; c.n < count && i < 30000; i++) {
    const queue = [];
    const players = Array.from({ length: seats }, (_, j) => ({ id: j + 1, isBot: true, stack: 3000,
      bot: { skill: 'master', arch: arch ?? roster[(i + j) % 5], rng: seeded(i * 359 + j * 821) } }));
    const table = new OfflineTable({ players, cash: true, smallBlind: 10, rng: seeded(7e5 + i), onEvent: (e) => queue.push(e) });
    table.nextHand();
    let opener;
    for (const e of queue) {
      if (e.type !== 'turn') continue;
      if (e.legal.street !== 'preflop') break;
      const raises = e.publicLine.filter((a) => a.kind === 'bet');
      if (opener === e.playerId) {
        const ctx = structuredClone({ ...e, cash: true });
        if (rethree) Object.values(ctx.publicStats).forEach((s) => Object.assign(s, rethree));
        if (hole) ctx.hole = hole;
        const d = decide(ctx, players[e.playerId - 1].bot);
        c.n++;
        c[{ [ACT.FOLD]: 'fold', [ACT.CALL]: 'call', [ACT.RAISE]: 'raise' }[d.action]]++;
        break;
      }
      if (opener) { table.act(e.playerId, ACT.FOLD); continue; }
      if (raises.length === 1) {
        opener = raises[0].id;
        table.act(e.playerId, ACT.RAISE, Math.round(table.h.currentBet * size));
        continue;
      }
      const d = decide({ ...e, cash: true }, players[e.playerId - 1].bot);
      table.act(e.playerId, d.action, d.amountTo);
    }
  }
  return { fold: c.fold / c.n, call: c.call / c.n, raise: c.raise / c.n };
}
const sizes = [2.5, 3.3, 5].map((size) => answers({ size }));
assert(sizes[1].fold > 0.4 && sizes[1].fold < 0.62, 'fold to a normal re-raise: ' + sizes[1].fold);
assert(sizes[0].fold < sizes[1].fold && sizes[1].fold < sizes[2].fold, 'bigger re-raises earn more folds');
assert(sizes.every((x) => x.raise > 0.03 && x.raise < 0.25));
const habit = (threes) => answers({ size: 3.3, rethree: { hands: 80, spots: 40, threes } }).fold;
assert(habit(20) < habit(1) - 0.08, 'a constant re-raiser gets less respect');
assert(answers({ size: 3.3, arch: 'rock' }).fold > answers({ size: 3.3, arch: 'station' }).fold + 0.08, 'styles differ');
const aces = answers({ size: 3.3, hole: [12, 25], count: 300 });
assert.equal(aces.fold, 0);
assert(aces.raise > 0.6 && aces.call > 0.05, 'aces are usually raised and sometimes trapped');
assert.equal(answers({ size: 3.3, hole: [0, 18], count: 300 }).fold, 1, '72 offsuit always folds');
console.log('PASS: re-raise defence by size, habit, style and hand;', sizes.map((x) => Math.round(100 * x.fold) + '%').join(' / '), 'folds');
