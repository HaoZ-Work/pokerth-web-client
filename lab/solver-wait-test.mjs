// The table waits for the solver: a late answer, no answer, leaving meanwhile.
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { seeded } from './eval/seeded.mjs';

// The offline server loads translations, which need browser globals.
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const k of ['window', 'document', 'localStorage', 'navigator', 'CustomEvent', 'Event']) {
  try {
    globalThis[k] = k === 'window' ? dom.window : dom.window[k];
  } catch {}
}
const { FakeServer } = await import('../public/modules/offline/server.mjs');
const { answer } = await import('../public/modules/offline/pro.mjs');
const { pheStrength } = await import('../public/modules/offline/bots.mjs');

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
function open(mode, seed) {
  const asked = [], acts = [];
  const srv = new FakeServer({ deliver() {}, rng: seeded(seed), pace: (fn) => setTimeout(fn, 0),
    botSkill: 'pro', config: { maxPlayers: 6, guiSpeed: 11, delayHands: 0, timeout: 60 },
    async askSolver(job) {
      structuredClone(job); // what postMessage does
      asked.push(job);
      if (mode === 'silent') return null;
      if (mode === 'broken') throw Error('no worker');
      if (mode === 'held') await new Promise((r) => { srv.release = r; });
      return answer({ ...job, iterations: 30, rivers: 3 }, pheStrength);
    } });
  srv._onStartRequest();
  srv._onStartAck();
  const act = srv.table.act.bind(srv.table);
  srv.table.act = (id, ...rest) => { const ok = act(id, ...rest); acts.push({ id, ok }); return ok; };
  return { srv, asked, acts };
}
async function run(mode, seed, until) {
  const game = open(mode, seed), { srv } = game;
  for (let i = 0; i < 6000 && !until(game); i++) {
    await wait();
    // The player checks or folds.
    if (srv._humanTimer) srv._onMyAction({ 4: [srv.table.h.currentBet > (srv.table.h.streetCommit[1] || 0) ? 1 : 2] });
  }
  srv._clearHumanTimer();
  assert(until(game), mode + ' got stuck');
  return game;
}
for (const mode of ['normal', 'silent', 'broken']) {
  const { srv, acts } = await run(mode, 5, (g) => g.asked.length >= 6 && g.srv.table.handNum > 5);
  assert(acts.every((a) => a.ok), mode + ' made an illegal action');
  srv.stopped = true;
}
const { srv, acts } = await run('held', 5, (g) => g.srv.release);
const before = acts.length;
await wait(60);
assert.equal(acts.length, before, 'the table moved on without the solver');
srv.release();
for (let i = 0; i < 200 && acts.length === before; i++) await wait(10);
assert(acts.length > before, 'the late answer was not played');
srv.stopped = true;
const left = await run('held', 9, (g) => g.srv.release);
const count = left.acts.length;
left.srv._closeAndReset();
left.srv.release();
await wait(300);
assert.equal(left.acts.length, count, 'an answer arrived after leaving and was played');
console.log('PASS: solver answers in time, late, missing, broken, and after leaving');
process.exit(0);
