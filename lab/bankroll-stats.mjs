const ratio = (value, base) => (base > 0 ? value / base : null);
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

// Normal approximation based on independent observations. Callers choose the
// observation unit: one hand for the journal, one rotated deal for evaluation.
export function interval(values, scale = 100) {
  const n = values.length;
  const avg = mean(values);
  const half = n > 1 ? 1.96 * Math.sqrt(values.reduce((sum, v) => sum + (v - avg) ** 2, 0) / (n * (n - 1))) : null;
  return { hands: n, rate: n ? avg * scale : null, low: half === null ? null : (avg - half) * scale,
    high: half === null ? null : (avg + half) * scale };
}

export function bankrollStats(account, sittings) {
  let equity = account.opening, peak = equity, maxDrawdown = 0, maxDrawdownPct = 0, largestLossPct = 0;
  let previous = null;
  const curve = [];
  const point = (at, delta) => {
    equity += delta;
    peak = Math.max(peak, equity);
    const drawdown = peak - equity;
    const drawdownPct = drawdown / peak;
    maxDrawdown = Math.max(maxDrawdown, drawdown);
    maxDrawdownPct = Math.max(maxDrawdownPct, drawdownPct);
    curve.push({ at, equity, drawdown });
  };
  point(account.opened_at, 0);
  const discipline = { stops: 0, leftAtStop: 0, afterStopHands: 0, afterStopNet: 0,
    rebuys: 0, rebuyAmount: 0, overFive: 0 };
  const groups = { loss: [], win: [] };
  const bbResults = [];
  const history = [];
  for (const { hands, buys, ...s } of sittings) {
    const [first, ...rebuys] = buys;
    discipline.rebuys += rebuys.length;
    discipline.rebuyAmount += rebuys.reduce((sum, b) => sum + b.amount, 0);
    const buyShare = ratio(first?.amount, first?.equity_before);
    if (buys.some((b) => ratio(b.amount, b.equity_before) > 0.05)) discipline.overFive++;
    const vpip = mean(hands.map((h) => Number(h.vpip)));
    const pfr = mean(hands.map((h) => Number(h.pfr)));
    if (previous) groups[previous].push({ buyShare, blind: s.small_blind, vpip, pfr });
    const buyIn = buys.reduce((sum, b) => sum + b.amount, 0);
    let net = 0, stopHand = null, afterStop = 0;
    if (s.kind === 'sng') point(s.opened_at, -buyIn);
    for (const h of hands) {
      largestLossPct = Math.max(largestLossPct, ratio(-h.net, equity) ?? 0);
      if (s.kind !== 'cash') continue;
      if (stopHand !== null) {
        afterStop++;
        discipline.afterStopHands++;
        discipline.afterStopNet += h.net;
      }
      net += h.net;
      if (stopHand === null && net <= -s.stop_loss) stopHand = h.hand_no;
      bbResults.push(h.net / h.big_blind);
      point(h.played_at, h.net);
    }
    if (stopHand !== null) {
      discipline.stops++;
      if (s.close_reason === 'left' && !afterStop) discipline.leftAtStop++;
    }
    if (s.kind === 'sng') {
      if (s.close_reason === 'finished') point(s.closed_at, s.prize);
      net = (s.prize ?? 0) - buyIn;
    }
    previous = s.closed_at && net ? (net < 0 ? 'loss' : 'win') : null;
    const last = hands.at(-1);
    history.push({ ...s, result: net, buy_in: buyIn, first_buy_in: first?.amount, buy_share: buyShare,
      stack: s.kind === 'cash' ? buyIn + net : null, stop_reached: stopHand !== null,
      hands: hands.length, session: last?.session_key ?? null, game: last?.game_no ?? null });
  }
  const after = Object.fromEntries(Object.entries(groups).map(([key, rows]) => [key, {
    n: rows.length, withHands: rows.filter((s) => s.vpip !== null).length,
    ...Object.fromEntries(['buyShare', 'blind', 'vpip', 'pfr'].map((k) =>
      [k, mean(rows.map((s) => s[k]).filter((v) => v !== null))])),
  }]));
  return { equity, peak, drawdown: peak - equity, drawdownPct: (peak - equity) / peak, maxDrawdown, maxDrawdownPct,
    largestLossPct, curve, discipline, after, skill: interval(bbResults), history };
}
