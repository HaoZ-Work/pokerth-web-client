// Restricted heads-up push/fold. The BB has no legal raise against a covering shove.
import { decide } from '../../public/modules/offline/bots.mjs';
import { styles } from '../../public/modules/offline/master.mjs';
import { evaluateCardCodes, cardCode } from '../../public/vendor/phe.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = process.argv[2];
const load = (file) => JSON.parse(fs.readFileSync(root + '/' + file));
const refs = load('nash.json'),
  ranks = 'AKQJT98765432',
  depths = [5, 10, 20];
const policies = Object.fromEntries(
  ['gpt-6.2-sol', 'gpt-6.3-astra', 'numeric'].map((m) => [m, load(m + '-push.json')]),
);
const EV = (role, depth, i) => refs[depth][role === 'SB' ? 'push' : 'call'][i];
function choose(actor, role, depth, i) {
  if (actor === 'ref') return EV(role, depth, i) > 0;
  if (Object.hasOwn(policies, actor)) {
    const row = policies[actor][role + depth + '_' + ranks[Math.floor(i / 13)]];
    assert.match(row, /^[01]{13}$/);
    return row[i % 13] === '1';
  }
  assert.equal(role, 'BB');
  const r = Math.floor(i / 13),
    c = i % 13;
  const hole = [12 - r, 12 - c + (r < c ? 0 : 13)];
  const all = depth * 20,
    call = all - 20;
  const ctx = {
    hole,
    board: [],
    legal: {
      street: 'preflop',
      bb: 20,
      canCheck: false,
      canRaise: false,
      canFold: true,
      canCall: true,
      callAmt: call,
      pot: all + 20,
      maxRaiseTo: all,
      minRaiseTo: 2 * all - 20,
    },
    gameState: 'preflop',
    playerId: 2,
    aggressorId: 1,
    posFromButton: 1,
    numActive: 2,
    numPlayers: 2,
    stack: call,
    invested: 20,
    deadMoney: 0,
    stackBB: call / 20,
    mRatio: call / 30,
    opponents: [{ id: 1, opened: true, entered: true, street: all, committed: all, stack: 0, bets: [] }],
    publicLine: [{ id: 1, cards: 0, kind: 'bet', to: all, size: (all - 10) / 30, faced: true }],
    publicStats: { 1: { hands: 0, entered: 0, raises: 0, faced: 0, folds: 0, post: 0, bets: 0 } },
  };
  const action = decide(ctx, {
    rng: () => 0.37,
    skill: actor === 'expert' ? 'expert' : 'master',
    arch: actor,
    aggr: 0.65,
  }).action;
  assert(['call', 'fold'].includes(action));
  return action === 'call';
}
const report = [];
const failures = [];
for (const actor of [...Object.keys(styles), 'expert', ...Object.keys(policies)])
  for (const role of Object.hasOwn(policies, actor) ? ['SB', 'BB'] : ['BB']) {
    const loss = [],
      accuracy = [];
    for (const depth of depths) {
      let delta = 0,
        agree = 0;
      for (let i = 0; i < 169; i++) {
        const ev = EV(role, depth, i);
        if (!ev || choose(actor, role, depth, i) === ev > 0) agree++;
        else {
          delta += Math.abs(ev);
          const row = Math.floor(i / 13),
            col = i % 13;
          const hand =
            ranks[Math.min(row, col)] +
            ranks[Math.max(row, col)] +
            (row === col ? '' : row < col ? 's' : 'o');
          if (actor === 'tag' && role === 'BB')
            failures.push({
              depth,
              hand,
              ev,
              choices: Object.fromEntries(
                ['tag', 'expert', ...Object.keys(policies)].map((m) => [m, choose(m, role, depth, i)]),
              ),
            });
        }
      }
      loss.push(+(delta / 169).toFixed(4));
      accuracy.push(agree);
    }
    report.push({ actor, role, accuracy, loss, mean: +(loss.reduce((a, b) => a + b) / 3).toFixed(4) });
  }
// Heads-up fixed-policy contest. Reverse seats on every deal.
const deck = Array.from({ length: 52 }, (_, i) => i);
const codes = deck.map((i) => cardCode('23456789TJQKA'[i % 13], 'dhsc'[Math.floor(i / 13)]));
const index = (x, y) => {
  const a = 12 - (x % 13),
    b = 12 - (y % 13);
  return ((x / 13) | 0) === ((y / 13) | 0)
    ? 13 * Math.min(a, b) + Math.max(a, b)
    : 13 * Math.max(a, b) + Math.min(a, b);
};
let seed = 84291;
function deal() {
  for (let i = 0; i < 9; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const j = i + Math.floor(((seed >>> 0) / 4294967296) * (52 - i));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const [a, b, c, d] = deck,
    board = deck.slice(4, 9).map((i) => codes[i]);
  const win = Math.sign(
    evaluateCardCodes([codes[c], codes[d], ...board]) - evaluateCardCodes([codes[a], codes[b], ...board]),
  );
  return [index(a, b), index(c, d), win];
}
const paired = [];
for (const depth of depths) {
  const [sol, astra] = Object.keys(policies);
  const pairs = [
    [sol, astra],
    [sol, 'numeric'],
    [astra, 'numeric'],
    ['numeric', 'ref'],
  ];
  const sums = pairs.map(() => [0, 0]);
  const strategies = {};
  for (const actor of [sol, astra, 'numeric', 'ref'])
    for (const role of ['SB', 'BB']) {
      strategies[actor + role] = Array.from({ length: 169 }, (_, i) => choose(actor, role, depth, i));
    }
  const n = 100000;
  for (let k = 0; k < n; k++) {
    const [a, b, w] = deal();
    function sbResult(sb, bb) {
      return !strategies[sb + 'SB'][a] ? -0.5 : !strategies[bb + 'BB'][b] ? 1 : w * depth;
    }
    for (const [j, [x, y]] of pairs.entries()) {
      const net = (sbResult(x, y) - sbResult(y, x)) / 2;
      sums[j][0] += net;
      sums[j][1] += net * net;
    }
  }
  for (const [j, [x, y]] of pairs.entries()) {
    const avg = sums[j][0] / n;
    paired.push({
      depth,
      x,
      y,
      deals: n,
      bb100: +(100 * avg).toFixed(3),
      se: +(100 * Math.sqrt((sums[j][1] / n - avg * avg) / (n - 1))).toFixed(3),
    });
  }
}
console.log(
  JSON.stringify({
    report,
    paired,
    failures: failures.sort((a, b) => Math.abs(b.ev) - Math.abs(a.ev)).slice(0, 5),
  }),
);
