// Does the solver help in tournaments? Half the seats play as `pro`, half as
// `master`. Every deal is played twice with the sides swapped.
// usage: node lab/eval/tourney.mjs [games] [seats] [seed] [streets]
import fs from 'node:fs';
import { OfflineTable } from '../../public/modules/offline/engine.mjs';
import { decide } from '../../public/modules/offline/bots.mjs';
import { proDecision } from '../../public/modules/offline/pro.mjs';
import { styles } from '../../public/modules/offline/master.mjs';
import { interval } from '../bankroll-stats.mjs';
import { seeded } from './seeded.mjs';

const [games = 40, seats = 6, seed = 7100000] = process.argv.slice(2, 5).map(Number);
if (process.argv[5]) proDecision.streets = process.argv[5].split(',');
const roster = Object.keys(styles), prizes = [0.5, 0.3, 0.2];
let solved = 0;
function play(i, side) {
  const queue = [];
  const players = Array.from({ length: seats }, (_, j) => ({ id: j + 1, isBot: true, stack: 3000,
    bot: { skill: (i + j) % 2 === side ? 'pro' : 'master', arch: roster[(i + (j >> 1)) % roster.length],
      rng: seeded((seed + i) * 359 + j * 821) } }));
  const table = new OfflineTable({ players, smallBlind: 10, raiseEvery: 8, rng: seeded(seed + i), onEvent: (e) => queue.push(e) });
  const out = [];
  let before = new Map();
  table.start();
  for (const e of queue) {
    if (e.type === 'handStart') before = new Map(players.map((p) => [p.id, p.stack + (table.h.committed[p.id] || 0)]));
    if (e.type === 'turn') {
      const d = decide(e, players[e.playerId - 1].bot);
      solved += +(d.why === 'solver');
      if (!table.act(e.playerId, d.action, d.amountTo)) throw Error('illegal action');
    }
    if (e.type === 'handComplete' || e.type === 'gameOver') {
      // Out in the same hand: the bigger stack places higher.
      const gone = players.filter((p) => !p.stack && !out.includes(p)).sort((a, b) => before.get(a.id) - before.get(b.id));
      out.push(...gone);
      if (e.type === 'gameOver') break;
      table.nextHand();
    }
  }
  out.push(...players.filter((p) => !out.includes(p)));
  const share = out.reverse().slice(0, 3).reduce((s, p, k) => s + (p.bot.skill === 'pro' ? prizes[k] : 0), 0);
  return { share, win: +(out[0].bot.skill === 'pro') };
}
const shares = [];
let wins = 0;
for (let i = 0; i < games; i++) {
  const a = play(i, 0), b = play(i, 1);
  shares.push(a.share + b.share - 1);
  wins += a.win + b.win;
}
if (process.env.GAINS) fs.writeFileSync(process.env.GAINS, JSON.stringify(shares));
const { rate, low, high } = interval(shares);
// 0 means both halves win the same prize money; +10 means 55% against 45%.
console.log(JSON.stringify({ games: games * 2, seats, seed, streets: proDecision.streets, solved,
  wins: wins + '/' + games * 2, prizeEdgePct: +rate.toFixed(1), low: +low.toFixed(1), high: +high.toFixed(1) }));
