// The local player's seat is always 1 in the PokerTH web recorder.
export function summarize(r) {
  const { hand: h, game, players, actions, sid, source, at, meta } = r;
  const int = (n) => Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
  const fail = () => {
    throw new Error('invalid hand');
  };
  if (
    !['live', 'pdb'].includes(source) ||
    !/^\d{4}-\d\d-\d\d_\d{6}$/.test(sid) ||
    !int(h.handID) ||
    !int(h.uniqueGameID) ||
    game.uniqueGameID !== h.uniqueGameID ||
    !int(h.bbAmount) ||
    !int(h.Seat_1_Cash) ||
    !Number.isFinite(Date.parse(at)) ||
    !Array.isArray(actions) ||
    !actions.length ||
    actions.length > 500 ||
    !Array.isArray(players) ||
    players.length > 10 ||
    !Array.isArray(h.board)
  )
    fail();
  const seats = new Map(players.map((p) => [p.seat, p.player]));
  if (
    seats.size !== players.length ||
    !seats.get(1) ||
    players.some((p) => !int(p.seat) || p.seat > 10 || typeof p.player !== 'string' || p.player.length > 128)
  )
    fail();
  const live = players
    .map((p) => p.seat)
    .filter((s) => h['Seat_' + s + '_Cash'] > 0)
    .sort((a, b) => a - b);
  if (!live.includes(1) || live.length < 2) fail();
  const idx = live.indexOf(h.dealerSeat);
  const pos = (live.length - idx) % live.length;
  const position =
    h.dealerSeat === 1
      ? live.length === 2
        ? 'BTN/SB'
        : 'BTN'
      : h.bbSeat === 1
        ? 'BB'
        : h.sbSeat === 1
          ? 'SB'
          : pos === live.length - 1
            ? 'CO'
            : pos === live.length - 2
              ? 'HJ'
              : pos === 3
                ? 'UTG'
                : 'UTG+' + (pos - 3);
  let vpip = false,
    pfr = false,
    calls = 0,
    raises = 0,
    allin = false,
    sd = false,
    collected = 0,
    paid = 0;
  let wonPot = false,
    place = null,
    stage = -1,
    street = 0,
    highest = 0;
  for (const { action: a, amount, seat, beRo } of actions) {
    if (
      !seats.has(seat) ||
      !Number.isInteger(beRo) ||
      beRo < 0 ||
      beRo > 4 ||
      typeof a !== 'string' ||
      a.length > 64 ||
      !(amount == null || amount === 0 || int(amount))
    )
      fail();
    if (beRo !== stage) {
      stage = beRo;
      street = 0;
      highest = 0;
    }
    const wager = a === 'bets' || a === 'is all in with';
    const blind = a.startsWith('posts ');
    const raise = wager && amount > highest;
    if (wager || blind) highest = Math.max(highest, amount || 0);
    if (a === 'wins' || a === 'wins (side pot)') wonPot = true;
    if (seat !== 1) continue;
    if (a === 'wins' || a === 'wins (side pot)') collected += amount || 0;
    if (a === 'shows' || a === 'has') sd = true;
    if (a === 'wins game') place = 1;
    if (a === 'is all in with') allin = true;
    if (wager || a === 'calls' || blind) {
      // calls are deltas. Bets and all-ins are totals on the current street.
      const cost = Math.min(h.Seat_1_Cash - paid, Math.max(0, amount - (wager ? street : 0)));
      street += cost;
      paid += cost;
      if (!blind) {
        if (raise) raises++;
        else calls++;
        if (stage === 0) {
          vpip = true;
          if (raise) pfr = true;
        }
      }
    }
  }
  if (!wonPot) fail();
  const net =
    source === 'live' && Number.isSafeInteger(meta?.net)
      ? meta.net
      : source === 'pdb' && int(r.nextStack)
        ? r.nextStack - h.Seat_1_Cash
        : collected - paid;
  if (source === 'live' && meta?.place) place = meta.place;
  else if (net <= -h.Seat_1_Cash && h.Seat_1_Cash > 0) place = live.length === 2 ? 2 : null;
  return [
    sid,
    h.uniqueGameID,
    h.handID,
    at,
    source,
    seats.get(1),
    live.length,
    position,
    h.bbAmount,
    net,
    vpip,
    pfr,
    collected > 0,
    sd,
    raises,
    calls,
    allin,
    place,
    JSON.stringify(r),
  ];
}

export async function insertHands(pool, rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) throw new Error('invalid batch');
  const batch = rows.map(summarize);
  const client = await pool.connect();
  let added = 0;
  try {
    await client.query('BEGIN');
    for (const v of batch) {
      // Never replace a live engine observation with a log re-import.
      const result = await client.query(
        `INSERT INTO training_hand
        (session_key,game_no,hand_no,played_at,source,hero,players,position,big_blind,
         net,vpip,pfr,won,showdown,raises,calls,all_in,place,record)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
        ON CONFLICT (session_key,game_no,hand_no) DO NOTHING`,
        v,
      );
      added += result.rowCount;
    }
    await client.query('COMMIT');
    return added;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
