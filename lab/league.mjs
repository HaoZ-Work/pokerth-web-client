// Reproducible tournament evaluation: rotate seat assignments, hold the deal
// stream separate from all policies, and never pass a table to a decision.
import { OfflineTable, ACT } from '../public/modules/offline/engine.mjs';
import { decide, pickArchetype } from '../public/modules/offline/bots.mjs';
import { styles } from '../public/modules/offline/master.mjs';
import assert from 'node:assert/strict';
const [style = 'mix', count = '60', size = '6', base = '12000', mode = 'even'] = process.argv.slice(2);
const games = Number(count),
  seats = Number(size),
  seed = Number(base);
const roster = Object.keys(styles);
assert(style === 'mix' || roster.includes(style));
assert(seats >= 2 && seats <= 10 && games > 0);
const k =
  mode === 'solo' ? 1 : mode === 'fold' || mode === 'shove' || mode === 'call' ? seats - 1 : seats / 2;
assert(Number.isInteger(k));
function random(a) {
  return () => {
    let t = (a = (a + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const result = {
  style,
  games,
  seats,
  seed,
  mode,
  wins: 0,
  top3: 0,
  hands: 0,
  actions: 0,
  opps: 0,
  voluntary: 0,
  raises: 0,
  postAgg: 0,
  postCall: 0,
  threeOpp: 0,
  three: 0,
};
for (let i = 0; i < games; i++) {
  const deal = random(seed + i);
  const players = Array.from({ length: seats }, (_, j) => {
    const slot = (j + i) % seats;
    const rng = random((i + seed) * 359 + 821 * j);
    const policy =
      slot < k
        ? { skill: 'master', arch: style === 'mix' ? roster[(slot + i) % roster.length] : style }
        : { skill: 'expert', ...pickArchetype(rng, 'expert') };
    return { id: j + 1, isBot: true, bot: { rng, ...policy }, stack: 3000 };
  });
  const queue = [];
  const table = new OfflineTable({
    players,
    smallBlind: 10,
    raiseEvery: 8,
    rng: deal,
    onEvent: (e) => queue.push(e),
  });
  let done = false;
  const probe = players.find((x) => x.bot.skill === 'expert');
  let placed = false;
  table.start();
  for (let j = 0; j < queue.length; j++) {
    const ev = queue[j];
    if (ev.type === 'handStart') {
      result.hands++;
      assert(table.handNum < 1000);
    }
    if (ev.type === 'turn') {
      const l = ev.legal,
        bot = players[ev.playerId - 1].bot;
      const d =
        ev.playerId !== probe.id || !['fold', 'shove', 'call'].includes(mode)
          ? decide(ev, bot)
          : mode === 'shove' && l.canRaise
            ? { action: ACT.RAISE, amountTo: l.maxRaiseTo }
            : { action: l.canCheck ? ACT.CHECK : mode === 'fold' ? ACT.FOLD : ACT.CALL };
      if (d.action === ACT.RAISE)
        assert(
          l.canRaise && d.amountTo <= l.maxRaiseTo && d.amountTo >= Math.min(l.maxRaiseTo, l.minRaiseTo),
        );
      else assert({ check: l.canCheck, call: l.canCall, fold: l.canFold }[d.action]);
      result.actions++;
      if (
        bot.skill === 'master' &&
        ev.numPlayers >= 4 &&
        ev.stackBB >= 15 &&
        l.street === 'preflop' &&
        l.canRaise &&
        ev.invested <= l.bb &&
        ev.opponents.filter((o) => o.opened).length === 1
      ) {
        result.threeOpp++;
        if (d.action === ACT.RAISE) result.three++;
      }
      if (bot.skill === 'master' && ev.numPlayers >= 4 && ev.stackBB >= 15 && l.street !== 'preflop') {
        if (d.action === ACT.RAISE) result.postAgg++;
        if (d.action === ACT.CALL) result.postCall++;
      }
      assert(table.act(ev.playerId, d.action, d.amountTo));
    }
    if (ev.type === 'gameOver' || ev.type === 'handComplete') {
      assert.equal(
        players.reduce((sum, p) => sum + p.stack, 0),
        seats * 3000,
      );
      if (!placed && (!probe.in || ev.type === 'gameOver')) {
        if ((probe.in ? 1 : table.livePlayers().length + 1) <= 3) result.top3++;
        placed = true;
      }
      if (table.h._order.length >= 4)
        for (const p of table.h._order) {
          if (
            p.bot.skill !== 'master' ||
            p.stack + table.h.committed[p.id] - (table.h.results.find((x) => x.playerId === p.id)?.won || 0) <
              15 * table.bb
          )
            continue;
          result.opps++;
          result.voluntary += Number(table.h.lines[p.id].entered);
          result.raises += Number(table.h.lines[p.id].opened);
        }
      if (ev.type === 'gameOver') {
        done = true;
        result.wins += Number(players[ev.winnerId - 1].bot.skill === 'master');
      } else table.nextHand();
    }
  }
  assert(done);
}
console.log(JSON.stringify(result));
