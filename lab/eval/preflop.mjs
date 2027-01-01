// Preflop habits of the bots in real cash deals, by decision and position.
// usage: node lab/eval/preflop.mjs [hands] [seats] [seed] [--classic]
import { OfflineTable, ACT } from '../../public/modules/offline/engine.mjs';
import { decide } from '../../public/modules/offline/bots.mjs';
import { styles } from '../../public/modules/offline/master.mjs';
import { seeded } from './seeded.mjs';

const [hands = 20000, seats = 6, seed = 3310000] = process.argv.slice(2).filter((x) => !x.startsWith('-')).map(Number);
const cash = !process.argv.includes('--classic');
const roster = Object.keys(styles);
const names = { 0: 'BTN', 1: 'SB', 2: 'BB', [seats - 1]: 'CO', [seats - 2]: 'HJ' };
const table = {};
const note = (arch, node, action) => {
  for (const who of ['all', arch]) {
    const c = ((table[node] ??= {})[who] ??= { n: 0, fold: 0, call: 0, raise: 0 });
    c.n++;
    c[action]++;
  }
};
for (let i = 0; i < hands; i++) {
  const queue = [];
  const players = Array.from({ length: seats }, (_, j) => ({
    id: j + 1, isBot: true, stack: 3000,
    bot: { skill: 'master', arch: roster[(i + j) % roster.length], rng: seeded((seed + i) * 359 + j * 821) },
  }));
  const game = new OfflineTable({ players, cash: true, smallBlind: 10, rng: seeded(seed + i), onEvent: (e) => queue.push(e) });
  game.nextHand();
  for (const e of queue) {
    if (e.type !== 'turn') continue;
    if (e.legal.street !== 'preflop') break;
    const { bot } = players[e.playerId - 1];
    const d = decide({ ...e, cash }, bot);
    const line = e.publicLine;
    const raises = line.filter((a) => a.kind === 'bet');
    const callers = line.some((a) => a.kind === 'call');
    const mine = raises.some((a) => a.id === e.playerId);
    const seat = names[e.posFromButton] ?? 'EP' + (e.posFromButton - 2);
    // Postflop order: small blind first, button last.
    const last = (pos) => (pos === 0 ? seats : pos);
    const villain = raises.length && (((raises.at(-1).id - e.playerId + e.posFromButton) % seats) + seats) % seats;
    const place = raises.length && last(e.posFromButton) > last(villain) ? 'IP' : 'OOP';
    const act = { [ACT.FOLD]: 'fold', [ACT.CHECK]: 'call', [ACT.CALL]: 'call', [ACT.RAISE]: 'raise' }[d.action];
    if (!callers) {
      if (!raises.length) note(bot.arch, 'open ' + seat, act);
      else if (raises.length === 1) note(bot.arch, 'vs open ' + (['SB', 'BB'].includes(seat) ? seat : 'IP'), act);
      else if (raises.length === 2 && mine) note(bot.arch, 'vs 3-bet ' + place, act);
      else if (raises.length === 3 && mine) note(bot.arch, 'vs 4-bet ' + place, act);
      else if (raises.length === 2) note(bot.arch, 'cold vs 3-bet', act);
    }
    game.act(e.playerId, d.action, d.amountTo);
  }
}
const pct = (x) => (100 * x).toFixed(0).padStart(3);
console.log('fold/call/raise %  ' + ['all', ...roster].map((x) => x.padEnd(13)).join(''));
for (const node of Object.keys(table).sort())
  console.log(node.padEnd(19) + ['all', ...roster].map((who) => {
    const c = table[node][who];
    return (c ? `${pct(c.fold / c.n)}/${pct(c.call / c.n)}/${pct(c.raise / c.n)}` : '-').padEnd(13);
  }).join('') + (table[node].all.n));
