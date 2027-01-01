import assert from 'node:assert/strict';
import { OfflineTable, ACT } from '../public/modules/offline/engine.mjs';
import { decide, pickArchetype, ARCHETYPES } from '../public/modules/offline/bots.mjs';

const config = (skill, rng = () => 0.67) => ({ skill, rng, arch: 'tag', aggr: 0.65, ...ARCHETYPES.tag });
const table = (n = 10) => {
  const events = [];
  const game = new OfflineTable({
    players: Array.from({ length: n }, (_, i) => ({ id: i + 1, stack: 3000 })),
    onEvent: (e) => events.push(e),
  });
  game.start();
  return { game, turn: () => events.filter((e) => e.type === 'turn').at(-1) };
};
const { turn } = table();
const aa = { ...turn(), hole: [12, 25] };
assert.equal(aa.numPlayers, 10);
assert.equal(aa.posFromButton, 3);
assert.equal(decide(aa, config('hard')).action, ACT.FOLD);
assert.equal(decide(aa, config('expert')).action, ACT.RAISE);
assert.equal(decide({ ...aa, hole: [5, 13] }, config('expert')).action, ACT.FOLD);
for (const value of [0, 0.2, 0.4, 0.7, 0.9999])
  assert(['tag', 'lag'].includes(pickArchetype(() => value, 'expert').arch));

const { game, turn: next } = table(3);
const act = (a, size) => assert(game.act(next().playerId, a, size));
act(ACT.RAISE, 70);
act(ACT.FOLD);
act(ACT.CALL);
let ctx = next();
assert.equal(ctx.legal.street, 'flop');
assert.equal(ctx.deadMoney, 10);
assert.equal(ctx.opponents.length, 1);
assert.equal(ctx.opponents[0].opened, true);
assert.deepEqual(Object.keys(ctx.opponents[0]).sort(), [
  'bets',
  'committed',
  'entered',
  'id',
  'opened',
  'pos',
  'stack',
  'street',
]);
act(ACT.CHECK);
act(ACT.RAISE, 75);
ctx = next();
assert.deepEqual(ctx.opponents[0].bets, ['flop']);
const d = decide(ctx, config('expert'));
// The same visible state must produce the same action after hidden cards change.
game.h.hole[ctx.opponents[0].id] = [1, 2];
game.h.deck.reverse();
assert.deepEqual(decide(ctx, config('expert')), d);
const short = { ...aa, stack: 25, legal: { ...aa.legal, maxRaiseTo: 25 } };
assert.equal(decide(short, config('expert')).amountTo, 25);
assert.equal(decide({ ...aa, legal: { ...aa.legal, canRaise: false } }, config('expert')).action, ACT.CALL);
console.log('PASS: hard AA regression fixture, expert premiums, public-only ranges, legal short raises');

// Regression: two short all-ins below the SB used to leave an orphan side pot.
{
  const log = [];
  const players = [1180, 15720, 1100].map((stack, i) => ({ id: i + 1, stack }));
  const shortTable = new OfflineTable({ players, smallBlind: 1280, onEvent: (e) => log.push(e) });
  shortTable.start();
  assert(shortTable.act(1, ACT.CALL));
  assert.deepEqual(
    log.filter((e) => e.type === 'turn').map((e) => e.playerId),
    [1],
  );
  assert.equal(
    players.reduce((total, p) => total + p.stack, 0),
    18000,
  );
  assert(log.some((e) => e.type === 'showdown'));
  console.log('PASS: short blind with no outstanding call runs out and conserves chips');
}
