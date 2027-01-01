// The solver against results that can be derived by hand.
import assert from 'node:assert/strict';
import { solve, pairIndex } from '../public/modules/offline/solver.mjs';
import { pheStrength } from '../public/modules/offline/bots.mjs';

const card = (s) => '23456789TJQKA'.indexOf(s[0]) + 13 * 'dhsc'.indexOf(s[1]);
const cards = (s) => s.match(/../g).map(card);
const range = (list) => {
  const r = new Float64Array(1326);
  for (const [hand, w = 1] of list) r[pairIndex(...cards(hand))] = w;
  return r;
};
// Nuts or air against a bluff catcher. A pot-size bet must be a bluff one time
// in three, and the catcher must call half the time.
{
  const board = cards('AsKdQc7h2h');
  const r = solve({ board, pot: 100, stack: 100, rank: pheStrength, iterations: 3000, budget: 20000, trim: 0,
    ranges: [range([['JdTd'], ['5c4c']]), range([['AdJh']])], sizes: [1], raises: [], maxRaises: 1 });
  const bet = (h) => r.strategy(...cards(h)).find((x) => x.kind === 'raise').p;
  assert(bet('JdTd') > 0.97, 'the nuts bet');
  assert(Math.abs(bet('5c4c') - 0.5) < 0.04, 'half as many bluffs as value bets: ' + bet('5c4c'));
  assert(r.exploitability() < 0.01);
  const facing = solve({ board, pot: 100, stack: 100, rank: pheStrength, iterations: 3000, budget: 20000, trim: 0,
    ranges: [range([['JdTd'], ['5c4c']]), range([['AdJh']])], sizes: [1], raises: [], maxRaises: 1, path: [{ kind: 'raise', to: 100 }] });
  const call = facing.strategy(...cards('AdJh')).find((x) => x.kind === 'call').p;
  assert(Math.abs(call - 0.5) < 0.05, 'the catcher calls half: ' + call);
}
// Wide ranges: low exploitability on both streets, within the time of a turn.
const wide = () => Float64Array.from({ length: 1326 }, (_, i) => 0.3 + ((i * 7919) % 1000) / 1000);
for (const [name, text, options, limit] of [
  ['river', 'AsKd7c7h2h', { iterations: 300 }, 0.012], ['turn', 'AsKd7c6h', { iterations: 60, rivers: 48, sizes: [0.7], raises: [1], maxRaises: 1 }, 0.03]]) {
  const r = solve({ board: cards(text), pot: 100, stack: 300, rank: pheStrength, ranges: [wide(), wide()], budget: 60000, ...options });
  const gap = r.exploitability();
  console.log(name, 'hands', r.hands, 'iterations', r.iterations, 'ms', r.ms, 'exploitability', (100 * gap).toFixed(2) + '% of the pot');
  assert(gap > -0.001 && gap < limit);
}
// An unusual real bet size joins the tree.
{
  const r = solve({ board: cards('AsKd7c7h2h'), pot: 100, stack: 300, rank: pheStrength, ranges: [wide(), wide()],
    path: [{ kind: 'check' }, { kind: 'raise', to: 61 }] });
  const s = r.strategy(...cards('7d7s'));
  assert(s.find((x) => x.kind === 'fold').p < 0.01);
  assert(Math.abs(s.reduce((n, x) => n + x.p, 0) - 1) < 1e-5);
}
console.log('PASS: known bluffing game, small exploitability and real bet sizes');
