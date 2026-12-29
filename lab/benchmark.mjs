// Reproducible, offline benchmark. Independent deck and per-seat random streams.
import assert from 'node:assert/strict';
import { OfflineTable, ACT } from '../public/modules/offline/engine.mjs';
import { decide, pickArchetype } from '../public/modules/offline/bots.mjs';
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = seed;
    x = Math.imul(x ^ (x >>> 15), 1 | x);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const [games = 60, n = 6, experts = 3, seed = 9000] = process.argv.slice(2).map(Number);
const strategy = process.argv[6];
const stress = strategy === 'shove';
const passive = strategy === 'fold';
assert(n >= 2 && n <= 10 && experts >= 0 && experts <= n && games > 0);
const result = { games, n, experts, seed, expertWins: 0, hands: 0, decisions: 0 };
if (stress) result.shoveWins = 0;
if (passive) result.foldTop3 = 0;
for (let i = 0; i < games; i++) {
  const fresh = random(seed + i);
  const players = Array.from({ length: n }, (_, j) => {
    const skill = (j + i) % n < experts ? 'expert' : 'hard';
    const rng = random(fresh() * 4294967296);
    const style = pickArchetype(rng, skill);
    return {
      id: j + 1,
      stack: 3000,
      isBot: true,
      bot: { rng, skill, ...style, _barrelOn: style.arch !== 'station' },
    };
  });
  const queue = [];
  const table = new OfflineTable({
    players,
    smallBlind: 10,
    raiseEvery: 8,
    rng: random(fresh() * 4294967296),
    onEvent: (ev) => queue.push(ev),
  });
  table.start();
  let finished = false,
    foldPlaced = false;
  while (queue.length) {
    const ev = queue.shift();
    if (ev.type === 'handStart') {
      for (const { bot } of players)
        Object.assign(bot, { _barrels: 0, _barrelStreet: null, _hadDraw: false });
      result.hands++;
      assert(table.handNum < 1000);
    }
    if (ev.type === 'turn') {
      const d =
        passive && (ev.playerId - 1 + i) % n === n - 1
          ? { action: ev.legal.canCheck ? ACT.CHECK : ACT.FOLD }
          : stress && (ev.playerId - 1 + i) % n === n - 1
            ? ev.legal.canRaise
              ? { action: ACT.RAISE, amountTo: ev.legal.maxRaiseTo }
              : { action: ev.legal.canCheck ? ACT.CHECK : ACT.CALL }
            : decide(ev, players[ev.playerId - 1].bot);
      const l = ev.legal;
      if (d.action === ACT.RAISE)
        assert(
          l.canRaise && d.amountTo <= l.maxRaiseTo && d.amountTo >= Math.min(l.maxRaiseTo, l.minRaiseTo),
          JSON.stringify({ d, l, skill: players[ev.playerId - 1].bot.skill }),
        );
      else assert({ fold: l.canFold, check: l.canCheck, call: l.canCall }[d.action]);
      result.decisions++;
      assert(table.act(ev.playerId, d.action, d.amountTo));
    }
    if (ev.type === 'handComplete' || ev.type === 'gameOver') {
      assert.equal(
        players.reduce((sum, p) => sum + p.stack, 0),
        n * 3000,
        JSON.stringify({
          i,
          h: table.handNum,
          folds: table.h.folded,
          committed: table.h.committed,
          allin: table.h.allin,
          bb: table.bb,
          live: table.livePlayers().length,
        }),
      );
      const probe = players.find((p) => (p.id - 1 + i) % n === n - 1);
      if (passive && !foldPlaced && (!probe.in || ev.type === 'gameOver')) {
        const place = probe.in ? 1 : table.livePlayers().length + 1;
        if (place <= 3) result.foldTop3++;
        foldPlaced = true;
      }
      if (ev.type === 'gameOver') {
        if (players[ev.winnerId - 1].bot.skill === 'expert') result.expertWins++;
        if (stress && (ev.winnerId - 1 + i) % n === n - 1) result.shoveWins++;
        finished = true;
      }
    }
    if (ev.type === 'handComplete') table.nextHand();
  }
  assert(finished);
}

console.log(JSON.stringify(result));
