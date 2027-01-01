// Does a player with weak cards profit from attacking the bots?
// One seat steals (steal) or re-raises an opener (three) with cards it would
// normally fold, then plays on like the bot in that seat. Folding at that point
// is worth zero, so above zero the attack is worth making with any two cards.
// barrel is the re-raise followed by a half-pot bet on any flop.
// usage: node lab/eval/probe.mjs <steal|three|barrel> [hands] [seats] [seed] [size] [checkout]
import path from 'node:path';
import { OfflineTable, ACT } from '../../public/modules/offline/engine.mjs';
import { styles } from '../../public/modules/offline/master.mjs';
import { interval } from '../bankroll-stats.mjs';
import { seeded } from './seeded.mjs';

const [spot = 'three', ...rest] = process.argv.slice(2);
const [hands = 4000, seats = 6, seed = 4310000, size = { steal: 2.5, three: 3.3, barrel: 3.3 }[spot]] = rest.slice(0, 4).map(Number);
const root = rest[4] ?? '.';
const { decide } = await import(path.resolve(root, 'public/modules/offline/bots.mjs'));
const roster = Object.keys(styles);

function play(i) {
  const queue = [];
  const players = Array.from({ length: seats }, (_, j) => ({
    id: j + 1, isBot: true, stack: 3000,
    bot: { skill: 'master', arch: roster[(i + j) % roster.length], rng: seeded((seed + i) * 359 + j * 821) },
  }));
  const table = new OfflineTable({ players, cash: true, smallBlind: 10, rng: seeded(seed + i), onEvent: (e) => queue.push(e) });
  table.nextHand();
  let who, before, folded = true, flop = null;
  for (const e of queue) {
    if (e.type !== 'turn') continue;
    const l = e.legal, raises = e.publicLine.filter((a) => a.kind === 'bet');
    const calls = e.publicLine.some((a) => a.kind === 'call');
    const due = !who && l.street === 'preflop' && l.canRaise && !calls && {
      steal: !raises.length && [0, 1, seats - 1].includes(e.posFromButton),
      three: raises.length === 1,
      barrel: raises.length === 1,
    }[spot];
    // Spread the attack over the seats instead of always taking the first one.
    if (due && (i + e.posFromButton) % 2 === 0 &&
      decide({ ...e, cash: true }, { ...players[e.playerId - 1].bot, rng: seeded(seed + i * 7) }).action === ACT.FOLD) {
      who = e.playerId;
      before = players[who - 1].stack;
      table.act(who, ACT.RAISE, Math.round(size * table.h.currentBet));
      continue;
    }
    if (spot === 'barrel' && e.playerId === who && l.street === 'flop' && l.canCheck && l.canRaise) {
      flop = true;
      table.act(who, ACT.RAISE, Math.min(l.maxRaiseTo, Math.max(l.minRaiseTo, Math.round(l.pot / 2))));
      continue;
    }
    const d = decide({ ...e, cash: true }, players[e.playerId - 1].bot);
    if (who && e.playerId !== who && d.action !== ACT.FOLD) {
      folded = false;
      if (flop && l.callAmt) flop = false;
    }
    table.act(e.playerId, d.action, d.amountTo);
  }
  return who ? { net: (players[who - 1].stack - before) / 20, folded, flop } : null;
}
if (!['steal', 'three', 'barrel'].includes(spot)) throw Error('unknown spot');
const nets = [];
let folds = 0, flops = 0, flopFolds = 0;
for (let i = 0; i < hands; i++) {
  const r = play(i);
  if (!r) continue;
  nets.push(r.net);
  folds += Number(r.folded);
  flops += Number(r.flop !== null);
  flopFolds += Number(r.flop === true);
}
// Result per attack in big blinds. Folding at the same point is worth zero.
const { rate, low, high } = interval(nets, 1);
console.log(JSON.stringify({ spot, seats, size, n: nets.length, allFold: +(folds / nets.length).toFixed(3),
  ...(flops ? { flopFold: +(flopFolds / flops).toFixed(3) } : {}),
  bb: +rate.toFixed(2), low: +low.toFixed(2), high: +high.toFixed(2) }));
