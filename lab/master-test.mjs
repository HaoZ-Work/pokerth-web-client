import assert from 'node:assert/strict';
import { OfflineTable, ACT } from '../public/modules/offline/engine.mjs';
import { decide } from '../public/modules/offline/bots.mjs';
import { styles } from '../public/modules/offline/master.mjs';
import { matrix } from '../public/modules/offline/ranges.mjs';
import { allInShare, attribution } from '../public/lab/analysis.mjs';

function random() {
  let x = 0x4173659;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}
assert.equal(matrix.length, 169);
assert(matrix.every((r) => r.length === 9 && r.every((x) => x >= 0 && x <= 1)));
// Reissue a real engine decision after swapping all other private cards and
// reversing the unseen deck. Every observation and decision must be identical.
const events = [];
const table = new OfflineTable({
  players: [1, 2, 3].map((id) => ({ id, stack: 3000 })),
  rng: random(),
  onEvent: (e) => events.push(e),
});
table.start();
let turns = 0;
for (let i = 0; i < 80; i++) {
  const t = events.at(-1);
  if (t.type === 'handComplete') {
    if (table.handNum >= 2) break;
    table.nextHand();
    continue;
  }
  assert.equal(t.type, 'turn');
  for (const p of t.opponents) {
    assert.deepEqual(Object.keys(p).sort(), [
      'bets',
      'committed',
      'entered',
      'id',
      'opened',
      'pos',
      'stack',
      'street',
    ]);
    assert.deepEqual(Object.keys(t.publicStats[p.id]).sort(), [
      'bets',
      'entered',
      'faced',
      'folds',
      'hands',
      'post',
      'raises',
      'spots',
      'threes',
    ]);
  }
  const before = structuredClone(t);
  for (const p of t.opponents) {
    for (let j = 0; j < 2; j++) {
      const spare = table.h.deck.pop();
      table.h.deck.unshift(table.h.hole[p.id][j]);
      table.h.hole[p.id][j] = spare;
    }
  }
  table.h.deck.reverse();
  table._requestAction(table.players.find((p) => p.id === t.playerId));
  const after = events.at(-1);
  assert.deepEqual(after, before);
  for (const arch of Object.keys(styles)) {
    const act = (ctx) => decide(ctx, { skill: 'master', arch, rng: random() });
    const a = act(before);
    assert.deepEqual(a, act(after));
    assert(a.why);
  }
  turns++;
  if (t.legal.street === 'flop' && t.posFromButton === 1) table.act(t.playerId, ACT.RAISE, 80);
  else table.act(t.playerId, t.legal.canCheck ? ACT.CHECK : ACT.CALL);
}
assert(turns >= 24);
assert.equal(table.observations[2].hands, 2);
assert(table.observations[2].entered > 0);
console.log(
  'PASS: identical observations and decisions after changing every hidden card across',
  turns,
  'turns and five styles',
);

// Turn all-in with a made royal flush. No future card can change equity.
const hand = {
  Seat_1_Cash: 500,
  Seat_2_Cash: 500,
  Seat_1_Card_1: 12,
  Seat_1_Card_2: 11,
  Seat_2_Card_1: 50,
  Seat_2_Card_2: 51,
  board: [10, 9, 8, 2, 27],
};
const actions = [
  { seat: 1, beRo: 2, action: 'is all in with' },
  { seat: 2, beRo: 2, action: 'calls' },
];
assert.deepEqual(allInShare(hand, actions), { street: 2, count: 44, fraction: 1 });
assert.equal(allInShare({ ...hand, Seat_2_Card_1: null }, actions), null);
assert.equal(allInShare({ ...hand, Seat_3_Cash: 100 }, actions), null);
const flop = actions.map((a) => ({ ...a, beRo: 1 }));
assert.equal(allInShare(hand, flop).count, 990);
assert.equal(allInShare({ ...hand, board: [10, 9, 8, 17, 28] }, flop).fraction, 1);
assert.deepEqual(
  attribution([
    { finish: 'uncontested', net: 100, bb: 20 },
    { finish: 'showdown', net: -25, bb: 50 },
  ]).map((x) => x.bb),
  [5, -0.5],
);
console.log('PASS: all-in equity, missing cards, multiway exclusion, BB attribution');
