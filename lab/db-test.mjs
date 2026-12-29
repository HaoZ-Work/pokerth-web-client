import assert from 'node:assert/strict';
import pg from 'pg';
import os from 'node:os';
import { insertHands, summarize } from './hands.mjs';
import { readFile } from 'node:fs/promises';
const pool = new pg.Pool({
  host: os.homedir() + '/.local/share/poker-lab',
  port: 55486,
  user: 'pokerlab',
  database: 'poker_lab_test',
  max: 1,
});
const db = await pool.connect();
const isolated = { connect: async () => ({ query: db.query.bind(db), release: () => {} }) };
const schema = 'test_' + Date.now();
const a = (seat, action, amount, beRo = 0) => ({ seat, action, amount, beRo });
const row = {
  source: 'pdb',
  sid: '2026-01-01_120000',
  at: '2026-01-01T12:00:00Z',
  game: { uniqueGameID: 1 },
  players: [
    { seat: 1, player: 'A' },
    { seat: 2, player: 'B' },
  ],
  hand: {
    handID: 1,
    uniqueGameID: 1,
    bbAmount: 20,
    Seat_1_Cash: 100,
    Seat_2_Cash: 100,
    board: [],
    dealerSeat: 1,
    sbSeat: 1,
    bbSeat: 2,
  },
  actions: [
    a(1, 'posts small blind', 10),
    a(2, 'posts big blind', 20),
    a(1, 'bets', 60),
    a(2, 'calls', 40),
    a(2, 'bets', 40, 1),
    a(1, 'is all in with', 40, 1),
    a(1, 'shows', null, 4),
    a(1, 'wins', 200, 4),
  ],
};
try {
  assert.deepEqual(summarize(row).slice(7, 18), [
    'BTN/SB',
    20,
    100,
    true,
    true,
    true,
    true,
    1,
    1,
    true,
    null,
  ]);
  const allInCall = {
    ...row,
    actions: [
      a(1, 'posts small blind', 10),
      a(2, 'is all in with', 100),
      a(1, 'is all in with', 100),
      a(2, 'wins', 200, 4),
    ],
  };
  assert.deepEqual(summarize(allInCall).slice(9, 12), [-100, true, false]);
  assert.throws(() => summarize({ ...row, actions: [] }));
  await db.query('CREATE SCHEMA ' + schema);
  await db.query('SET search_path TO ' + schema);
  const migration = await readFile(new URL('./migrations/001.sql', import.meta.url), 'utf8');
  await db.query(migration);
  await db.query(migration);
  assert.equal(await insertHands(isolated, [row, row]), 1);
  assert.equal(await insertHands(isolated, [row]), 0);
  assert.equal(await insertHands(isolated, [{ ...row, sid: '2026-01-02_120000' }]), 1);
  const rejects = [
    'game_no=0',
    'hand_no=0',
    "source='other'",
    "hero=''",
    "session_key=''",
    'position=null',
    "record='{}'",
    'big_blind=0',
    'players=1',
    'place=11',
    'calls=-1',
    'raises=-1',
    'pfr=true,vpip=false',
  ];
  for (const sql of rejects)
    await assert.rejects(db.query('UPDATE training_hand SET ' + sql), (e) =>
      ['23514', '23502'].includes(e.code),
    );
  assert.equal((await db.query('SELECT count(*) FROM training_hand')).rows[0].count, '2');
  console.log('PASS: PostgreSQL migrations, constraints, idempotency, blind/raise and all-in settlement');
} finally {
  await db.query('DROP SCHEMA ' + schema + ' CASCADE');
  db.release();
  await pool.end();
}
