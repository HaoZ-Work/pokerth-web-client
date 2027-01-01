// The action bar sends the chips added now. The engine wants the street total.
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

// The offline server loads translations, which need browser globals.
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const k of ['window', 'document', 'localStorage', 'navigator', 'CustomEvent', 'Event']) {
  try {
    globalThis[k] = k === 'window' ? dom.window : dom.window[k];
  } catch {}
}
const { FakeServer } = await import('../public/modules/offline/server.mjs');
const { ACT } = await import('../public/modules/offline/engine.mjs');

function sent(npa, chips, committed) {
  let call;
  FakeServer.prototype._onMyAction.call(
    {
      meId: 1,
      cfg: { smallBlind: 10 },
      _clearHumanTimer() {},
      _react() {},
      table: { bb: 20, players: [], h: { streetCommit: { 1: committed } }, act: (...args) => (call = args) },
    },
    { 4: [npa], 5: [chips] },
  );
  return call;
}
assert.deepEqual(sent(4, 60, 0), [1, ACT.RAISE, 60]);
assert.deepEqual(sent(5, 284, 20), [1, ACT.RAISE, 304]);
assert.deepEqual(sent(6, 2980, 20), [1, ACT.RAISE, 3000]);
assert.equal(sent(3, 40, 20)[1], ACT.CALL);
console.log('PASS: raises and all-ins keep the chips already committed on the street');
