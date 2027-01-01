// Is the solver opponent stronger? Same deal, same seat, same five opponents:
// the seat is played once by each version and the results are subtracted.
// usage: [STACKS=mixed] node lab/eval/swap.mjs [deals] [seats] [seed] [streets] [table]
//   STACKS=mixed: every seat brings what it would at a cash table, else 150 BB
//   streets: turn,river   table: master or pro (who sits in the other seats)
import { OfflineTable, ACT } from '../../public/modules/offline/engine.mjs';
import { decide } from '../../public/modules/offline/bots.mjs';
import { proDecision } from '../../public/modules/offline/pro.mjs';
import { styles } from '../../public/modules/offline/master.mjs';
import fs from 'node:fs';
import { cashSeat } from '../../public/modules/offline/cash-seats.mjs';
import { interval } from '../bankroll-stats.mjs';
import { seeded } from './seeded.mjs';

const [deals = 400, seats = 6, seed = 9110000] = process.argv.slice(2, 5).map(Number);
if (process.argv[5]) proDecision.streets = process.argv[5].split(',');
const others = process.argv[6] ?? 'master';
const roster = Object.keys(styles);
let solved = 0, spent = 0, slowest = 0;
function play(i, seat, skill) {
  const queue = [];
  const players = Array.from({ length: seats }, (_, j) => ({ id: j + 1, isBot: true, stack: 3000,
    bot: { skill: j === seat ? skill : others, arch: roster[(i + j) % roster.length], rng: seeded((seed + i) * 359 + j * 821) } }));
  if (process.env.STACKS === 'mixed') {
    const rng = seeded((seed + i) * 7 + 3);
    for (const p of players) {
      const own = cashSeat(p.bot.arch, rng);
      Object.assign(p, own, { stack: Math.round(own.stack * 20) });
    }
  }
  const begin = players.map((p) => p.stack), chips = begin.reduce((a, b) => a + b);
  const table = new OfflineTable({ players, cash: true, smallBlind: 10, rng: seeded(seed + i), onEvent: (e) => queue.push(e) });
  table.nextHand();
  let used = false;
  for (const e of queue) {
    if (e.type !== 'turn') continue;
    const { bot } = players[e.playerId - 1];
    const begun = performance.now();
    const d = decide(e, bot);
    if (d.why === 'solver' && e.playerId === seat + 1) {
      const ms = performance.now() - begun;
      used = true; solved++; spent += ms; slowest = Math.max(slowest, ms);
    }
    if (!table.act(e.playerId, d.action, d.amountTo)) throw Error('illegal action');
  }
  if (players.reduce((s, p) => s + p.stack, 0) !== chips) throw Error('chips were lost');
  return { net: (players[seat].stack - begin[seat]) / 20, used };
}
const gains = [];
let changed = 0;
for (let i = 0; i < deals; i++) {
  let sum = 0;
  for (let seat = 0; seat < seats; seat++) {
    const a = play(i, seat, 'pro');
    // Without a solver decision both versions play the same hand.
    if (!a.used) continue;
    changed++;
    sum += a.net - play(i, seat, 'master').net;
  }
  gains.push(sum / seats);
}
if (process.env.GAINS) fs.writeFileSync(process.env.GAINS, JSON.stringify(gains));
const { rate, low, high } = interval(gains);
console.log(JSON.stringify({ deals, seats, seed, others, stacks: process.env.STACKS ?? 150, streets: proDecision.streets, hands: deals * seats, changed,
  gainBB100: +rate.toFixed(2), low: +low.toFixed(2), high: +high.toFixed(2),
  ms: Math.round(spent / (solved || 1)), slowest: Math.round(slowest) }));
