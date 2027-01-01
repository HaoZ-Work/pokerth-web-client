import assert from 'node:assert/strict';
import { solve, study, levels } from '../public/lab/study.mjs';
import { periods } from '../public/lab/trend.mjs';
import { standings, fiveRanks } from '../public/lab/settlement.mjs';
import { coachInput } from './coach.mjs';

for (const depth of levels) {
  for (const pos of ['SB', 'BB']) {
    assert(solve([12, 25], pos, depth).ev > 0);
    assert(solve([5, 13], pos, depth).ev < 0);
  }
}
assert(solve([12, 7], 'BB', 20).ev > 3.7);
assert.equal(solve([12, 7], 'SB', 8.5).approx, true);
assert.equal(solve([12, 7], 'BB', 21), null);
const h = {
  Seat_1_Cash: 400,
  Seat_2_Cash: 400,
  Seat_1_Card_1: 12,
  Seat_1_Card_2: 7,
  Seat_2_Card_1: 50,
  Seat_2_Card_2: 51,
  dealerSeat: 2,
  bbAmount: 20,
  sbSeat: 2,
  bbSeat: 1,
  board: [43, 23, 24, 17, 5],
};
const act = (seat, action, amount, beRo = 0) => ({ action, seat, amount, beRo });
const actions = [
  act(2, 'posts small blind', 10),
  act(1, 'posts big blind', 20),
  act(2, 'is all in with', 400),
  act(1, 'folds', null),
];
const a = study({ hand: h, actions });
assert.equal(a.spots[0].call, 380);
assert.equal(a.spots[0].price, 47.5);
assert.equal(a.benchmark.action, '跟注');
assert.equal(a.benchmark.loss, a.benchmark.ev);
assert.equal(study({ hand: { ...h, Seat_3_Cash: 200 }, actions }).benchmark, null);
const anonymized = coachInput({
  players: [{ player: 'PrivateHero' }],
  hand: h,
  actions,
  meta: { started: 'time' },
});
assert.deepEqual(anonymized, coachInput({ hand: { ...h, Seat_2_Card_1: 0, board: [] }, actions }));
assert(!JSON.stringify(anonymized).includes('PrivateHero'));
const fake = standings(
  {
    1: { money: 634, inHand: true, net: 334 },
    2: { money: 4744, inHand: true, net: 2544 },
    3: { money: 2250, net: -2878, inHand: true },
  },
  [
    { pid: 1, won: 634 },
    { pid: 2, won: 4744 },
  ],
  1,
);
assert.deepEqual(
  fake.map((r) => [r.pid, r.rank, r.net, r.invested]),
  [
    [1, 3, 334, 300],
    [2, 1, 2544, 2200],
    [3, 2, -2878, 2878],
  ],
);
const refunded = standings(
  { 1: { money: 2485, inHand: true, net: -1300 }, 2: { money: 2600, inHand: true, net: 1300 } },
  [
    { pid: 1, won: 2485 },
    { pid: 2, won: 2600 },
  ],
  1,
);
assert(!refunded.find((p) => p.hero).winner);
const x = { source: 'live', at: '2026-03-15T17:08:17Z', vpip: true, pfr: false };
assert.equal(periods([x, x, { ...x, source: 'pdb' }], true)[0].count, 2);
assert.equal(periods([x, { ...x, at: '2026-03-15T18:09:17Z' }], true).length, 2);
console.log('PASS: net pots/refunds, rankings, short-stack EV, privacy, pot odds, timestamps');

assert.equal(fiveRanks({ r: 2, tb: [9, 8, 12] }), 'J J 10 10 A');
assert.equal(fiveRanks({ r: 4, tb: [3] }), '5 4 3 2 A');
assert.equal(fiveRanks({ r: 9, tb: [] }), 'A K Q J 10');

const sideHand = { ...h, Seat_1_Cash: 100, Seat_2_Cash: 50 };
const shared = await import('../public/lab/settlement.mjs');
const sideActions = [
  act(1, 'is all in with', 100),
  act(2, 'is all in with', 50),
  act(1, 'wins (side pot)', 50, 4),
  act(2, 'wins', 100, 4),
];
const ledger = shared.historyRows(sideHand, sideActions, -50);
assert.equal(ledger.find((r) => r.hero).refund, 50);
assert.equal(ledger.find((r) => r.hero).winner, false);
assert.equal(ledger.find((r) => !r.hero).net, 50);
assert.deepEqual(shared.historyRows(sideHand, sideActions, -49), []);

// A zero-loss fold must never split the two players who reached showdown.
const showdownBoard = [4, 37, 34, 12, 38];
const seats = {
  1: { money: 4000, inHand: true, net: 1000, card1: 35, card2: 36 },
  2: { money: 7000, inHand: true, net: 0, folded: true, card1: 11, card2: 9 },
  3: { money: 2600, inHand: true, net: -400, card1: 25, card2: 39 },
  4: { money: 2400, inHand: true, net: -600, card1: 50, card2: 24 },
};
const order = (rows) => rows.map((r) => r.pid);
const results = standings(seats, [{ pid: 1, won: 2000 }], 2, showdownBoard);
assert.deepEqual(order(results), [1, 4, 3, 2]);
assert.equal(results[0].rank, 2);
assert.equal(results.at(-1).rank, 1);
const unseenFold = standings(seats, [{ pid: 1, won: 2000 }], 3, showdownBoard);
assert.deepEqual(order(unseenFold), [1, 4, 3, 2]);
assert.equal(unseenFold.at(-1).hole, null);
const split = standings(
  {
    1: { money: 200, net: 0, inHand: true, folded: true },
    2: { money: 300, net: 0, inHand: true },
    3: { money: 300, net: 0, inHand: true },
  },
  [
    { pid: 2, won: 100 },
    { pid: 3, won: 100 },
  ],
  1,
);
assert.deepEqual(order(split), [2, 3, 1]);
assert(!split.some((p) => p.winner));

const historic = {
  ...h,
  board: showdownBoard,
  Seat_1_Card_1: 35,
  Seat_1_Card_2: 36,
  Seat_3_Cash: 400,
  Seat_3_Card_1: 25,
  Seat_3_Card_2: 39,
};
const line = [
  act(2, 'folds', null),
  act(1, 'bets', 100),
  act(3, 'calls', 100),
  act(1, 'shows', null, 4),
  act(3, 'shows', null, 4),
  act(1, 'wins', 200, 4),
];
const replay = shared.historyRows(historic, line, 100);
assert.deepEqual(order(replay), [1, 3, 2]);
assert.deepEqual(replay[1].hole, [25, 39]);
assert.equal(replay[2].hole, null);
const mucked = shared.historyRows(
  historic,
  line.filter((a) => a.action !== 'shows'),
  100,
);
assert.equal(mucked[1].hole, null);
console.log('PASS: showdown first, independent chip ranks, ties, hidden hands and historic order');
