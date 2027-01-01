import { bankrollStats } from './bankroll-stats.mjs';

export const OPENING = 60000;
const ENTRY = 3000;
const MIN_BUY = 500;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const uuid = (s) => typeof s === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const validHero = (s) => typeof s === 'string' && s === s.trim() && s.length > 0 &&
  [...s].length <= 128 && !/[\x00-\x1f\x7f]/.test(s);
const fail = (status, error) => { throw Object.assign(new Error(error), { status }); };
const check = (ok) => { if (!ok) fail(400, 'invalid'); };
const openRequired = (row) => { if (row.closed_at) fail(409, 'closed'); };
const one = async (db, sql, args) => (await db.query(sql, args)).rows[0];
const numberFields = (row, fields) => {
  for (const k of fields) if (row[k] != null) row[k] = Number(row[k]);
  return row;
};
const accountRow = (r) => numberFields(r, ['id', 'opening']);
const sittingRow = (r) => numberFields(r, ['id', 'bankroll_id', 'stop_loss', 'prize']);
const buyRow = (r) => numberFields(r, ['amount', 'equity_before', 'stack_before']);

export async function transaction(pool, fn, begin = 'BEGIN') {
  const db = await pool.connect();
  try {
    await db.query(begin);
    const result = await fn(db);
    await db.query('COMMIT');
    return result;
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    db.release();
  }
}

async function balance(db, id) {
  const { equity } = await one(db, `SELECT b.opening + COALESCE(SUM(CASE WHEN s.kind = 'cash'
    THEN (SELECT SUM(h.net) FROM training_hand h WHERE h.sitting_id = s.id)
    ELSE COALESCE(s.prize, 0) - (SELECT SUM(i.amount) FROM buy_in i WHERE i.sitting_id = s.id)
    END), 0) AS equity FROM bankroll b LEFT JOIN sitting s ON s.bankroll_id = b.id
    WHERE b.id = $1 GROUP BY b.id`, [id]);
  return Number(equity);
}

async function tableLedger(db, id) {
  const r = await one(db, `SELECT count(*) AS hands, COALESCE(SUM(net),0) AS result,
    COALESCE(SUM(net),0) + (SELECT SUM(amount) FROM buy_in WHERE sitting_id=$1) AS stack
    FROM training_hand WHERE sitting_id=$1`, [id]);
  return numberFields(r, ['hands', 'result', 'stack']);
}

async function lockSitting(db, id) {
  // Lock the parent first, then read the current sitting in a fresh statement.
  // A concurrent close can change the sitting while this lock is acquired.
  const owner = await one(db, `SELECT b.id FROM bankroll b JOIN sitting s ON s.bankroll_id=b.id
    WHERE s.id=$1 FOR UPDATE OF b`, [id]);
  if (!owner) fail(404, 'missing');
  return sittingRow(await one(db, 'SELECT * FROM sitting WHERE id=$1', [id]));
}

async function lockKey(db, key) {
  // Concurrent retries can use different resource URLs. Serialize the key
  // before acquiring a bankroll lock, including when the row does not exist.
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text, 621))', [key]);
}

export async function getBankroll(pool, hero, id) {
  check((hero === null || validHero(hero)) && (id === null || positive(id)));
  return transaction(pool, async (db) => {
    if (id !== null) {
      const row = await one(db, 'SELECT b.hero FROM bankroll b JOIN sitting s ON s.bankroll_id=b.id WHERE s.id=$1', [id]);
      if (!row) fail(404, 'missing');
      hero = row.hero;
    }
    if (hero === null) {
      const row = await one(db, `SELECT COALESCE(
        (SELECT hero FROM bankroll WHERE closed_at IS NULL ORDER BY (hero='PokerLab-QA'), opened_at DESC, id DESC LIMIT 1),
        (SELECT hero FROM training_hand WHERE hero <> 'PokerLab-QA' ORDER BY played_at DESC,id DESC LIMIT 1)
      ) AS hero`);
      hero = row.hero;
    }
    const { rows } = await db.query('SELECT * FROM bankroll WHERE hero=$1 ORDER BY id DESC', [hero]);
    const account = rows.find((r) => !r.closed_at);
    const sealed = rows.filter((r) => r.closed_at).map(accountRow);
    const load = async (b) => {
      const { rows: ss } = await db.query('SELECT * FROM sitting WHERE bankroll_id=$1 ORDER BY id', [b.id]);
      if (!ss.length) return bankrollStats(accountRow(b), []);
      const { rows: archived } = await db.query(`SELECT h.sitting_id, h.hand_no, h.played_at, h.net, h.big_blind,
        h.session_key, h.game_no, h.vpip, h.pfr FROM training_hand h JOIN sitting s ON s.id=h.sitting_id
        WHERE s.bankroll_id=$1 ORDER BY h.sitting_id,h.hand_no`, [b.id]);
      const { rows: entries } = await db.query(`SELECT i.* FROM buy_in i JOIN sitting s ON s.id=i.sitting_id
        WHERE s.bankroll_id=$1 ORDER BY i.id`, [b.id]);
      const byId = new Map(ss.map((s) => [s.id, Object.assign(s, { hands: [], buys: [] })]));
      for (const h of archived) byId.get(h.sitting_id).hands.push(numberFields(h, ['net']));
      for (const buy of entries) byId.get(buy.sitting_id).buys.push(buyRow(buy));
      return bankrollStats(accountRow(b), ss.map(sittingRow));
    };
    for (const b of sealed) {
      const stats = await load(b);
      b.equity = stats.equity;
      b.history = stats.history.reverse();
    }
    if (!account) return { hero, account: null, equity: null, sitting: null, curve: [], sealed, history: [] };
    const stats = await load(account);
    const history = stats.history.reverse();
    return { hero, account, ...stats, history, sealed, sitting: history.find((s) => !s.closed_at) ?? null };
  }, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
}

export async function mutateBankroll(pool, path, body) {
  check(body && typeof body === 'object' && !Array.isArray(body));
  const { hero, review, kind, small_blind: blind, players, buy_in: entry, stop_loss: stop, key,
    amount, hands, forced } = body;
  if (path === '/api/bankroll') {
    check(validHero(hero));
    const r = await one(pool, `INSERT INTO bankroll(hero,opening) VALUES($1,$2)
      ON CONFLICT (hero) WHERE closed_at IS NULL DO NOTHING RETURNING *`, [hero, OPENING]);
    if (!r) fail(409, 'already_open');
    return accountRow(r);
  }
  if (path === '/api/bankroll/close') {
    const note = typeof review === 'string' ? review.trim() : '';
    check(validHero(hero) && [...note].length >= 20 && !note.includes('\0'));
    return transaction(pool, async (db) => {
      const b = await one(db, 'SELECT * FROM bankroll WHERE hero=$1 AND closed_at IS NULL FOR UPDATE', [hero]);
      if (!b) fail(409, 'closed');
      const open = await one(db, 'SELECT id FROM sitting WHERE bankroll_id=$1 AND closed_at IS NULL', [b.id]);
      if (open || await balance(db, b.id) >= MIN_BUY) fail(409, 'cannot_seal');
      return accountRow(await one(db, 'UPDATE bankroll SET closed_at=now(),review=$2 WHERE id=$1 RETURNING *',
        [b.id, note]));
    });
  }
  if (path === '/api/bankroll/sittings') {
    const cash = kind === 'cash';
    check(validHero(hero) && uuid(key) && Number.isInteger(players) && players <= 10 &&
      ((cash && [5, 10, 20].includes(blind) && players >= 2 && positive(stop) &&
        positive(entry) && entry >= 100 * blind && entry <= 300 * blind) ||
       (kind === 'sng' && blind === 10 && players >= 6 && entry === ENTRY && stop == null)));
    return transaction(pool, async (db) => {
      await lockKey(db, key);
      const old = await one(db, `SELECT s.*,b.hero,i.amount AS buy_in FROM sitting s
        JOIN bankroll b ON b.id=s.bankroll_id JOIN buy_in i ON i.sitting_id=s.id AND i.request_key=s.request_key
        WHERE s.request_key=$1`, [key]);
      if (old) {
        if (old.hero !== hero) fail(409, 'key_used');
        return { ...sittingRow(old), buy_in: Number(old.buy_in), closed_at: null, close_reason: null,
          prize: null, place: null, started_at: null };
      }
      const b = await one(db, 'SELECT * FROM bankroll WHERE hero=$1 AND closed_at IS NULL FOR UPDATE', [hero]);
      if (!b) fail(409, 'closed');
      if (await one(db, 'SELECT id FROM sitting WHERE bankroll_id=$1 AND closed_at IS NULL', [b.id]))
        fail(409, 'already_sitting');
      const equity = await balance(db, b.id);
      if (entry > equity) fail(409, 'insufficient');
      if (await one(db, 'SELECT id FROM buy_in WHERE request_key=$1', [key])) fail(409, 'key_used');
      const sitting = sittingRow(await one(db, `INSERT INTO sitting(bankroll_id,kind,small_blind,players,stop_loss,request_key)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING *`, [b.id, kind, blind, players, cash ? stop : null, key]));
      await db.query(`INSERT INTO buy_in(sitting_id,amount,equity_before,stack_before,request_key)
        VALUES($1,$2,$3,0,$4)`, [sitting.id, entry, equity, key]);
      return { ...sitting, hero, buy_in: entry };
    });
  }
  const [, raw, verb] = path.match(/^\/api\/bankroll\/sittings\/(\d+)\/(buys|close|start)$/) || [];
  const id = Number(raw);
  check(positive(id));
  if (verb === 'buys') check(positive(amount) && count(hands) && uuid(key));
  if (verb === 'close') check(count(hands) && (forced === undefined || typeof forced === 'boolean'));
  return transaction(pool, async (db) => {
    if (verb === 'buys') await lockKey(db, key);
    const s = await lockSitting(db, id);
    if (verb === 'buys') {
      const old = await one(db, 'SELECT * FROM buy_in WHERE request_key=$1', [key]);
      if (old) {
        if (Number(old.sitting_id) !== id || old.request_key === s.request_key) fail(409, 'key_used');
        buyRow(old);
        return { stack: old.stack_before + old.amount };
      }
    }
    if (verb === 'close' && s.close_reason === (forced ? 'forced' : 'left')) return s;
    openRequired(s);
    const ledger = await tableLedger(db, id);
    if (verb === 'start') {
      if (s.started_at || ledger.hands) fail(409, 'already_started');
      const started = await one(db, 'UPDATE sitting SET started_at=now() WHERE id=$1 RETURNING started_at', [id]);
      return { ...started, stack: s.kind === 'cash' ? ledger.stack : null };
    }
    if (!(verb === 'close' && forced) && hands !== ledger.hands) fail(409, 'unsynced');
    if (verb === 'close') {
      if (!forced && s.kind !== 'cash') fail(409, 'cash_only');
      return sittingRow(await one(db, 'UPDATE sitting SET closed_at=now(),close_reason=$2 WHERE id=$1 RETURNING *',
        [id, forced ? 'forced' : 'left']));
    }
    if (s.kind !== 'cash') fail(409, 'cash_only');
    const stack = ledger.stack + amount;
    const equity = await balance(db, s.bankroll_id);
    if (stack < 100 * s.small_blind || stack > 300 * s.small_blind) fail(409, 'size');
    if (stack > equity) fail(409, 'insufficient');
    await db.query(`INSERT INTO buy_in(sitting_id,amount,equity_before,stack_before,request_key) VALUES($1,$2,$3,$4,$5)`,
      [id, amount, equity, ledger.stack, key]);
    return { stack };
  });
}
