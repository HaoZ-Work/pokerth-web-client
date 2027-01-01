import assert from 'node:assert/strict';
import { ACT, OfflineTable } from '../public/modules/offline/engine.mjs';
import { decide } from '../public/modules/offline/bots.mjs';
import { context } from './eval/bench.mjs';

let state = 38571;
const rng = () => {
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  return (state >>> 0) / 4294967296;
};
const players = Array.from({ length: 6 }, (_, id) => ({ id: id + 1, stack: 3000, isBot: id !== 0 }));
let initial = 18000, topUps = 0, rebought = 0, busts = 0;
const queue = [];
const table = new OfflineTable({ cash: true, smallBlind: 10, raiseEvery: 1, raiseMode: 2, manualBlinds: [100],
  now: () => table.handNum * 120000, players, rng, onEvent: (e) => queue.push(e) });
for (let i = 0; i < 20000; i++) {
  queue.length = 0;
  if (!players[0].stack) {
    busts++;
    table.nextHand();
    assert.equal(table.handNum, i);
    assert.deepEqual(queue, []);
    assert(table.rebuy(1000));
    rebought += 1000;
  }
  const starting = new Map(players.map((p) => [p.id, p.isBot ? Math.max(p.stack, 3000) : p.stack]));
  topUps += players.reduce((sum, p) => sum + starting.get(p.id) - p.stack, 0);
  table.nextHand();
  assert.equal(table.handNum, i + 1);
  assert.equal(queue[0].sb, 10);
  assert.equal(queue[0].bb, 20);
  assert.deepEqual(new Map(queue[0].startStacks), starting);
  for (const e of queue) {
    assert(!['gameOver', 'eliminated'].includes(e.type));
    if (e.type !== 'turn') continue;
    assert.equal(e.cash, true);
    assert(!table.rebuy(1000), 'cannot add chips during a hand');
    const l = e.legal;
    const max = Math.min(l.maxRaiseTo, ...e.opponents.map((p) => p.stack + p.street));
    const action = l.canRaise && rng() < 0.17 ? ACT.RAISE : l.canCheck ? ACT.CHECK : rng() < 0.45 ? ACT.FOLD : ACT.CALL;
    assert(table.act(e.playerId, action, action === ACT.RAISE && rng() < 0.2 ? max : l.minRaiseTo));
  }
  assert.equal(queue.at(-1).type, 'handComplete');
  assert(players.every((p) => p.in && p.stack >= 0));
  assert.equal(players.reduce((n, p) => n + p.stack, 0), initial + topUps + rebought);
}
assert(topUps > 0 && rebought > 0 && busts > 0);
for (const hole of ['9d9h', 'AdJh']) {
  for (const arch of ['rock', 'tag', 'lag', 'station', 'maniac']) {
    const ctx = context({ street: 0, hole, board: '', pre: 'UTG/RAISE 2.5/HJ/RAISE 8',
      pos: 'CO', pot: 12, options: ['FOLD','CALL','RAISE 20','ALLIN'] });
    ctx.cash = true;
    const action = decide(ctx, { skill: 'master', arch, rng });
    assert(action.amountTo == null || action.amountTo < 30 * ctx.legal.bb, hole + ' ' + arch);
  }
}
console.log('PASS: 20,000 fixed-blind cash hands, chip conservation with top-ups/rebuys and deep preflop sizing');
