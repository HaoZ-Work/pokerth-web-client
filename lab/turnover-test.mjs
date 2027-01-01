// Opponents leave a cash table and others sit down. Tournaments keep theirs.
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { ACT, OfflineTable } from '../public/modules/offline/engine.mjs';
import { departure, stay } from '../public/modules/offline/cash-seats.mjs';
import { seeded } from './eval/seeded.mjs';
import { tourney } from '../public/modules/offline/tourney.mjs';

// The offline server loads translations, which need browser globals.
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const k of ['window', 'document', 'localStorage']) globalThis[k] = k === 'window' ? dom.window : dom.window[k];
const { FakeServer } = await import('../public/modules/offline/server.mjs');
const rng = seeded(90210);
// The rule itself.
const seat = { stack: 2000, buyIn: 100, until: 40 };
assert.equal(departure(seat, 39, 20, () => 0.99), null);
assert.equal(departure(seat, 40, 20, () => 0.99), 'done');
assert.equal(departure({ ...seat, stack: 0 }, 1, 20, () => 0.4), 'broke');
assert.equal(departure({ ...seat, stack: 0 }, 1, 20, () => 0.6), null);
assert.equal(departure({ ...seat, stack: 4500 }, 1, 20, () => 0.01), 'ahead');
assert.equal(departure({ ...seat, until: undefined }, 999, 20, () => 0), null, 'saves from before this rule');
const stays = Array.from({ length: 20000 }, () => stay(rng));
assert(Math.min(...stays) >= 15 && Math.abs(stays.reduce((a, b) => a + b) / 20000 - 80) < 3);

// A real offline server, with the seats changed between hands.
const names = ['rock', 'tag', 'lag', 'station', 'maniac'].flatMap((a) => [1, 2, 3, 4].map((i) => [a + i, '', a]));
const seen = [];
globalThis.pokerLab = { tablePlan: () => ({ id: 1, kind: 'cash', players: 8, small_blind: 10, stack: 2000, hero: 'H' }),
  seatChange: (list) => seen.push(...list) };
const server = new FakeServer({ rng, botPool: names, deliver() {}, pace() {} });
server._onCreate({});
server._onStartRequest();
server._onStartAck();
const table = server.table;
table.onEvent = () => {};
let changes = 0;
for (let hand = 0; hand < 600; hand++) {
  const before = table.players.map((p) => ({ ...p }));
  for (const p of table.players) if (p.isBot) table.observations[p.id].hands = 500;
  table.handNum = hand;
  const from = seen.length;
  server._turnover();
  const moved = seen.slice(from);
  changes += moved.length;
  assert.equal(table.players.length, 8);
  assert.deepEqual(table.players.map((p) => p.id), before.map((p) => p.id));
  assert.equal(table.players[0].stack, before[0].stack, 'the hero is never touched');
  assert.equal(new Set(table.players.map((p) => p.name)).size, 8);
  const changed = table.players.filter((p, i) => p.name !== before[i].name);
  assert.equal(changed.length, moved.length);
  for (const p of changed) {
    const b = server.players.find((x) => x.id === p.id);
    assert.equal(b.name, p.name);
    assert.equal(server.botCfg[p.id].arch, b.arch);
    assert.equal(server.botCfg[p.id].skill, 'pro');
    assert.equal(table.observations[p.id].hands, 0);
    assert(p.stack >= 400 && p.stack <= 6600 && p.until >= hand + 15);
  }
}
// Seven opponents who stay about 80 hands.
assert(changes > 35 && changes < 75, String(changes));
assert(new Set(server.players.slice(1).map((b) => b.arch)).size > 1);

// Leaving in the middle of a hand folds now, or at the next turn.
table.onEvent = (ev) => ev.type === 'turn' && (table.turn = ev);
table.nextHand();
for (let i = 0; i < 40 && table.h._pendingId !== 1; i++) table.act(table.h._pendingId, ACT.CALL);
if (table.h._pendingId === 1) {
  server.leaveAfterHand('fold');
  assert(table.h.folded[1]);
  assert.equal(server._g(), 0);
}

// The tournament blinds rise gently, never fall, then double.
const t = new OfflineTable({ ...tourney, raiseMode: 1, endRaiseMode: 1, rng,
  players: Array.from({ length: 2 }, (_, i) => ({ id: i + 1, stack: 1e9, isBot: true })), onEvent: () => {} });
t.start();
const blinds = [];
for (let i = 0; i < 200; i++) {
  blinds.push(t.sb);
  while (t.h._pendingId != null && !t.h.results && t.handNum === i + 1) if (!t.act(t.h._pendingId, ACT.FOLD)) break;
  t.nextHand();
}
assert.equal(blinds[9], 10);
assert.equal(blinds[10], 15);
assert.deepEqual([...new Set(blinds)], [10, ...tourney.manualBlinds, 6000, 12000].slice(0, new Set(blinds).size));
assert(new Set(blinds).size >= 18);
console.log('PASS: ' + changes + ' opponents replaced in 600 hands, leave mid-hand, gentle tournament blinds');
