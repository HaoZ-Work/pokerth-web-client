// Force one bet with any two cards and count how often everybody folds.
// Above break-even the bluff makes money by itself, so the bots fold too much.
// river: heads-up bet of size x pot. three / four: preflop re-raise to size x
// the last bet, against one raise or by the opener against a second raise.
import { OfflineTable, ACT } from '../../public/modules/offline/engine.mjs';
import { decide } from '../../public/modules/offline/bots.mjs';
import { styles } from '../../public/modules/offline/master.mjs';

const [spot = 'river', ...args] = process.argv.slice(2);
const [hands = 6000, seats = 6, seed = 1210000, size = 1] = args.map(Number);
if (!['river', 'three', 'four'].includes(spot)) throw Error('unknown spot');
const roster = Object.keys(styles);
function random(a) {
  return () => {
    let t = (a = (a + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const result = { spot, seats, size };
for (const cash of [true, false]) {
  let n = 0, folds = 0, need = 0;
  for (let i = 0; i < hands; i++) {
    const queue = [];
    const players = Array.from({ length: seats }, (_, j) => ({
      id: j + 1, isBot: true, stack: 3000,
      bot: { skill: 'master', arch: roster[(i + j) % roster.length], rng: random((seed + i) * 359 + j * 821) },
    }));
    const table = new OfflineTable({ players, cash: true, smallBlind: 10, rng: random(seed + i), onEvent: (e) => queue.push(e) });
    table.nextHand();
    let bluffer = null;
    for (const e of queue) {
      if (bluffer && e.type === 'endOfHandHide') folds += Number(e.playerId === bluffer);
      if (e.type !== 'turn') continue;
      const l = e.legal;
      const { bot } = players[e.playerId - 1];
      if (!bluffer && l.canRaise) {
        const raises = e.publicLine.filter((a) => a.kind === 'bet');
        const due = spot === 'river'
          ? l.street === 'river' && e.numActive === 2 && l.canCheck
          : l.street === 'preflop' && raises.length === (spot === 'three' ? 1 : 2) &&
            (spot === 'three' ? raises[0].id !== e.playerId : raises[0].id === e.playerId);
        const target = Math.round(size * (spot === 'river' ? l.pot : table.h.currentBet));
        const behind = Math.max(...e.opponents.map((p) => p.stack + p.street));
        if (due && target >= l.minRaiseTo && target < Math.min(l.maxRaiseTo, behind)) {
          bluffer = e.playerId;
          const cost = target - table.h.streetCommit[bluffer];
          n++;
          need += cost / (cost + l.pot);
          table.act(bluffer, ACT.RAISE, target);
          continue;
        }
      }
      const d = decide({ ...e, cash }, bot);
      // The first answer other than a fold settles the bluff as called.
      if (bluffer && d.action !== ACT.FOLD) break;
      table.act(e.playerId, d.action, d.amountTo);
    }
  }
  result[cash ? 'cash' : 'classic'] = { n, fold: +(folds / n).toFixed(3), breakEven: +(need / n).toFixed(3) };
}
console.log(JSON.stringify(result));
