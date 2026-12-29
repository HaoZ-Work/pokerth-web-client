import { context, project } from './bench.mjs';
import assert from 'node:assert/strict';
const test = {
  street: 1,
  board: 'QhTdJc',
  pre: 'BTN/2.5bb/BB/call',
  post: 'OOP_CHECK/IP_BET_3',
  pos: 'OOP',
  pot: 8.5,
  options: ['Fold', 'Call', 'Raise 9'],
  hole: 'KcKh',
};
const a = context(test);
assert.equal(a.playerId, 5);
assert.equal(a.opponents.length, 1);
assert.equal(a.legal.callAmt, 30);
assert.equal(a.legal.pot, 85);
assert.equal(a.stack, 975);
assert.equal(a.board.length, 3);
assert.equal(a.aggressorId, 3);
assert.deepEqual(a, context({ ...test, label: 'Call', future: 'AdAc' }));
assert.equal(project({ action: 'raise', amountTo: 80 }, test.options), 'Raise 9');
const b = context({ ...test, street: 0, pre: 'UTG/2.0bb/CO/6.5bb', board: '', post: '', pos: 'BTN' });
assert.equal(b.opponents.length, 4);
assert.equal(b.legal.callAmt, 65);
assert.equal(b.legal.minRaiseTo, 110);
assert.equal(b.legal.maxRaiseTo, 1000);
assert.equal(b.posFromButton, 0);
console.log('PASS: public-state projection, labels excluded, raise and position mapping');
