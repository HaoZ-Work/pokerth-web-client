import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import pg from 'pg';
import { getBankroll, mutateBankroll } from './bankroll.mjs';
import { insertHands } from './hands.mjs';

const config = { host: os.homedir() + '/.local/share/poker-lab', port: 55486, user: 'pokerlab',
  database: 'poker_lab_test', max: 5 };
const root = new pg.Pool(config);
const schema = 'bankroll_' + randomUUID().replaceAll('-', '');
const fresh = schema + '_fresh';
const pool = new pg.Pool({ ...config, options: '-c search_path=' + schema });
const empty = new pg.Pool({ ...config, options: '-c search_path=' + fresh });
const hero = 'PokerLab-QA';
const api = (path, body) => mutateBankroll(pool, '/api/bankroll' + path, body);
const status = (n, message) => (e) => e.status === n && (!message || e.message === message);
let seq = 0;
const hand = (id, num, net, { place, name = hero, stack = 3000, bb = 20 } = {}) => ({
  source: 'live', sid: '2026-01-01_120000', at: '2026-01-01T12:00:00Z',
  game: { uniqueGameID: id },
  hand: { handID: num, uniqueGameID: id, bbAmount: bb, Seat_1_Cash: stack, Seat_2_Cash: 3000,
    board: [], dealerSeat: 1, sbSeat: 1, bbSeat: 2 },
  players: [{ seat: 1, player: name }, { seat: 2, player: 'Bot' }],
  actions: [{ seat: 1, action: 'posts small blind', amount: 10, beRo: 0 },
    { seat: 2, action: 'wins', amount: 30, beRo: 4 }],
  meta: { ...(id < 1000 ? { sitting: id } : {}), net, place },
});
const plan = (more = {}) => ({ hero, kind: 'cash', small_blind: 10, players: 2, buy_in: 1000,
  stop_loss: 100, key: randomUUID(), ...more });
const create = (overrides) => api('/sittings', plan(overrides));
const close = (id, hands, forced) => api('/sittings/' + id + '/close', { hands, forced });
const buy = (id, amount, hands, key = randomUUID(), extra = {}) => api('/sittings/' + id + '/buys', { amount, hands, key, ...extra });
const data = () => getBankroll(pool, hero, null);
const rejectSQL = async (queries) => {
  for (const sql of queries) await assert.rejects(pool.query(sql), (e) => /^23/.test(e.code), sql);
};
try {
  await root.query('CREATE SCHEMA ' + schema);
  await root.query('CREATE SCHEMA ' + fresh);
  const migration = async (name) => readFile(new URL('migrations/' + name + '.sql', import.meta.url), 'utf8');
  const first = await migration('001'), second = await migration('002');
  for (let i = 0; i < 2; i++) {
    await empty.query(first);
    await empty.query(second);
  }
  assert.equal((await empty.query('SELECT count(*) FROM training_hand')).rows[0].count, '0');
  await pool.query(first);
  await insertHands(pool, [hand(1000, 1, 0, { name: 'Legacy' })]);
  await pool.query(second);
  await pool.query(first);
  await pool.query(second);
  assert.deepEqual((await pool.query('SELECT hero,sitting_id FROM training_hand')).rows,
    [{ hero: 'Legacy', sitting_id: null }]);
  assert.equal((await getBankroll(pool, null, null)).hero, 'Legacy');
  await assert.rejects(api('', { hero: ' ' }), status(400));
  const b = await api('', { hero });
  assert.equal(b.opening, 60000);
  await assert.rejects(api('', { hero }), status(409, 'already_open'));
  assert.equal((await getBankroll(pool, null, null)).hero, hero);
  await rejectSQL([
    "INSERT INTO bankroll(hero,opening) VALUES('',1)",
    "INSERT INTO bankroll(hero,opening) VALUES(repeat('a',129),1)",
    "INSERT INTO bankroll(hero,opening) VALUES('B',0)",
    "INSERT INTO bankroll(hero,opening,review) VALUES('B',1,'review')",
    "INSERT INTO bankroll(hero,opening,closed_at,review) VALUES('B',1,now(),E' \\t')",
    "INSERT INTO bankroll(hero,opening,closed_at) VALUES('B',1,now())",
  ]);

  for (const invalid of [{ small_blind: 15 }, { buy_in: 999 }, { buy_in: 3001 },
    { players: 1 }, { players: 11 }, { stop_loss: 0 }, { key: 'bad' }, { kind: 'sng', stop_loss: null }])
    await assert.rejects(create(invalid), status(400));
  const same = plan();
  const attempts = await Promise.allSettled([api('/sittings', same), api('/sittings', same), create()]);
  const entries = attempts.filter((x) => x.status === 'fulfilled').map((x) => x.value);
  const conflict = attempts.filter((x) => x.status === 'rejected');
  assert(entries.length >= 1 && conflict.length >= 1 && conflict.every((x) => status(409)(x.reason)));
  if (entries.length === 2) assert.deepEqual(entries[0], entries[1]);
  const s = entries[0];
  const id = s.id;
  assert.equal((await data()).sitting.stack, 1000);
  assert.equal((await data()).equity, 60000);
  const start = () => api('/sittings/' + id + '/start', {});
  assert.equal((await start()).stack, 1000);
  await assert.rejects(start(), status(409, 'already_started'));

  await rejectSQL([
    "UPDATE sitting SET kind='other'",
    'UPDATE sitting SET small_blind=0',
    'UPDATE sitting SET players=11',
    'UPDATE sitting SET stop_loss=NULL',
    'UPDATE sitting SET stop_loss=-1',
    "UPDATE sitting SET close_reason='left'",
    'UPDATE sitting SET closed_at=now()',
    "UPDATE sitting SET close_reason='other',closed_at=now()",
    "UPDATE sitting SET close_reason='finished',closed_at=now(),prize=0,place=2",
    'UPDATE sitting SET prize=-1',
    'UPDATE sitting SET place=1',
    'UPDATE sitting SET bankroll_id=999999',
    'INSERT INTO sitting(bankroll_id,kind,small_blind,players,stop_loss,request_key) SELECT bankroll_id,kind,small_blind,players,stop_loss,request_key FROM sitting',
    `INSERT INTO sitting(bankroll_id,kind,small_blind,players,stop_loss,request_key) SELECT bankroll_id,kind,small_blind,players,stop_loss,'${randomUUID()}' FROM sitting`,
    'UPDATE buy_in SET amount=0',
    'UPDATE buy_in SET equity_before=NULL',
    'UPDATE buy_in SET stack_before=-1',
    'UPDATE buy_in SET sitting_id=999999',
    'INSERT INTO buy_in(sitting_id,amount,equity_before,stack_before,request_key) SELECT sitting_id,amount,equity_before,stack_before,request_key FROM buy_in',
  ]);
  assert.equal(await insertHands(pool, [hand(id, 1, -800, { place: 2 })]), 1);
  await rejectSQL([
    'UPDATE training_hand SET sitting_id=999999 WHERE sitting_id IS NOT NULL',
    `UPDATE training_hand SET sitting_id=${id} WHERE sitting_id IS NULL`,
    `DELETE FROM sitting WHERE id=${id}`,
    `DELETE FROM bankroll WHERE id=${b.id}`,
  ]);
  assert.equal(await insertHands(pool, [{ ...hand(id, 1, 50), sid: '2026-01-01_120001' }]), 0);
  await assert.rejects(insertHands(pool, [hand(id, 2, 0, { name: 'Someone else' })]), /invalid sitting/);
  const unknown = hand(id, 2, 0);
  await assert.rejects(insertHands(pool, [{ ...unknown, meta: { sitting: 999999 } }]), /invalid sitting/);
  await assert.rejects(insertHands(pool, [{ ...unknown, meta: { sitting: '1' } }]), /invalid sitting/);
  await assert.rejects(insertHands(pool, [hand(id, 2, -3001)]), /invalid account hand/);
  await assert.rejects(buy(id, 700, 1), status(409, 'size'));
  await assert.rejects(buy(id, 800, 0, randomUUID(), { forced: true }), status(409, 'unsynced'));
  await assert.rejects(close(id, 0), status(409, 'unsynced'));
  const k = randomUUID();
  const buys = await Promise.all([buy(id, 2600, 1, k), buy(id, 2600, 1, k)]);
  assert.deepEqual(buys, [{ stack: 2800 }, { stack: 2800 }]);
  const overlap = await Promise.allSettled([buy(id, 150, 1), buy(id, 150, 1)]);
  assert.equal(overlap.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(overlap.find((x) => x.status === 'fulfilled').value.stack, 2950);
  assert(status(409, 'size')(overlap.find((x) => x.status === 'rejected').reason));
  assert.deepEqual(await buy(id, 2600, 1, k), { stack: 2800 });
  assert.equal((await close(id, 1)).close_reason, 'left');
  assert.equal((await close(id, 1)).close_reason, 'left');
  await assert.rejects(buy(id, 100, 1), status(409, 'closed'));
  assert.equal(await insertHands(pool, [hand(id, 2, -10)]), 1);
  assert.equal((await data()).history[0].result, -810);
  await assert.rejects(api('/close', { hero, review: 'A complete review of a training account' }), status(409));

  for (const place of [1, 2, 3, 5, null]) {
    const sng = await create({ kind: 'sng', stop_loss: null, players: 6, buy_in: 3000 });
    const id = sng.id;
    const pending = await data();
    assert.equal(pending.sitting.result, -3000);
    await assert.rejects(close(id, 0), status(409, 'cash_only'));
    await assert.rejects(buy(id, 1000, 0), status(409, 'cash_only'));
    if (!place) assert.equal((await close(id, 999, true)).close_reason, 'forced');
    const final = hand(id, 2, -3000, { place: place || 1 });
    assert.equal(await insertHands(pool, [final, final]), 1);
    assert.equal(await insertHands(pool, [hand(id, 1, 0)]), 1);
    const settled = (await data()).history[0];
    assert.equal(settled.close_reason, place ? 'finished' : 'forced');
    assert.equal(settled.prize, place ? ({ 1: 9000, 2: 5400, 3: 3600, 5: 0 })[place] : null);
    assert.equal(settled.place, place);
  }

  while ((await data()).equity >= 500) {
    const eq = (await data()).equity;
    const blind = eq < 2000 ? 5 : 20;
    const entry = Math.min(300 * blind, eq);
    const s = await create({ small_blind: blind, buy_in: entry });
    await insertHands(pool, [hand(s.id, 1, -entry, { stack: entry, bb: blind * 2 })]);
    if ((await data()).equity < 500)
      await assert.rejects(api('/close', { hero, review: 'A complete review of a training account' }), status(409));
    await close(s.id, 1, ++seq % 2 === 0);
  }
  await assert.rejects(create({ small_blind: 5, buy_in: 500 }), status(409, 'insufficient'));
  await assert.rejects(api('/close', { hero, review: '   Too short   ' }), status(400));
  const review = 'I reached the minimum and reviewed my last twenty hands.';
  await api('/close', { hero, review: '  ' + review + '  ' });
  assert.equal((await data()).account, null);
  const newAccount = await api('', { hero });
  assert.notEqual(newAccount.id, b.id);
  assert.equal((await data()).equity, 60000);
  assert.equal((await data()).sealed[0].review, review);
  console.log('PASS: migration twice, backwards compatibility, constraints, account ledger, concurrent retries, late hands, SNG and seal');
} finally {
  await pool.end();
  await empty.end();
  await root.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
  await root.query('DROP SCHEMA IF EXISTS ' + fresh + ' CASCADE');
  await root.end();
}
