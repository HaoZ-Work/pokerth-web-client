// Poker Lab Expert v1. The input is one seat's public decision context only.
// Rank all 1,326 starting combos once; percentages refer to combinations,
// not to showdown equity against an arbitrary number of players.
import { ACT } from './engine.mjs';

function openingScore(c, d) {
  const high = Math.max(c % 13, d % 13) + 2,
    low = Math.min(c % 13, d % 13) + 2;
  const suited = Math.floor(c / 13) === Math.floor(d / 13);
  if (high === low) return 22 + high * 1.55;
  const gap = high - low;
  return (
    high * 1.62 +
    low * 0.82 +
    (suited ? 2.45 : 0) +
    (gap === 1 ? 1.3 : gap === 2 ? 0.55 : 0) +
    (high === 14 ? 1.7 : 0) +
    (high === 14 && low <= 5 && suited ? 1 : 0)
  );
}
const percentile = new Float32Array(52 * 52);
const combos = [];
for (let c = 0; c < 52; c++)
  for (let d = c + 1; d < 52; d++) combos.push({ c, d, score: openingScore(c, d) });
combos.sort((a, b) => b.score - a.score);
for (let i = 0; i < combos.length; ) {
  let j = i + 1;
  while (j < combos.length && combos[j].score === combos[i].score) j++;
  const fraction = (i + j) / (2 * combos.length);
  for (; i < j; i++) {
    const { c, d } = combos[i];
    percentile[c * 52 + d] = percentile[d * 52 + c] = fraction;
  }
}

// Sample each rival before drawing future board cards. Stronger public
// betting lines tilt the distribution toward better holdings on the known
// board. Keep an unrestricted component so bluffs remain possible.
function projectedEquity(ctx, rng, rank) {
  const { board, hole, opponents } = ctx;
  const known = new Set([...board, ...hole]);
  const deck = Array.from({ length: 52 }, (_, i) => i).filter((c) => !known.has(c));
  const rivals = opponents.map((p) => {
    const aggression = p.bets.length;
    return {
      pre: p.opened ? 3 : p.entered ? 1 : 0,
      bets: aggression
        ? Math.min(7, 1 + aggression + (p.id === ctx.aggressorId && ctx.legal.callAmt > 0 ? 2 : 0))
        : 0,
    };
  });
  const samples = Math.ceil(1250 / Math.sqrt(Math.max(1, rivals.length)));
  let sum = 0;
  for (let i = 0; i < samples; i++) {
    let first = 0;
    for (const rival of rivals) {
      let quality = -Infinity,
        a,
        b;
      const tries = rng() < 0.13 ? 1 : 1 + rival.pre + rival.bets;
      for (let k = 0; k < tries; k++) {
        const x = first + Math.floor(rng() * (deck.length - first));
        let y = first + Math.floor(rng() * (deck.length - first - 1));
        if (y >= x) y++;
        const pa = deck[x],
          pb = deck[y];
        const q = rival.bets
          ? -rank([pa, pb, ...board]) - 500 * percentile[52 * pa + pb]
          : -percentile[52 * pa + pb];
        if (q > quality) {
          quality = q;
          a = x;
          b = y;
        }
      }
      if (b === first) b = a;
      [deck[first], deck[a]] = [deck[a], deck[first]];
      first++;
      [deck[first], deck[b]] = [deck[b], deck[first]];
      first++;
    }
    const full = board.slice();
    while (full.length < 5) {
      const x = first + Math.floor(rng() * (deck.length - first));
      [deck[first], deck[x]] = [deck[x], deck[first]];
      full.push(deck[first++]);
    }
    const mine = rank([...hole, ...full]);
    let split = 1;
    for (let o = 0; o < rivals.length; o++) {
      const other = rank([deck[2 * o], deck[2 * o + 1], ...full]);
      if (other < mine) {
        split = 0;
        break;
      }
      if (other === mine) split++;
    }
    if (split) sum += 1 / split;
  }
  return sum / samples;
}

export function expertDecision(ctx, bot, rng, rank) {
  const { legal: L, stack, numPlayers: n, posFromButton: pos, hole, opponents } = ctx;
  const call = L.callAmt,
    bb = L.bb,
    paid = L.maxRaiseTo - stack,
    price = paid + call;
  const check = { action: ACT.CHECK },
    fold = { action: ACT.FOLD };
  const match = L.canCheck ? check : { action: ACT.CALL };
  const pass = L.canCheck ? check : fold;
  const backed = opponents.filter((p) => p.stack > 0);
  const raise = (amount) => {
    if (!L.canRaise || !backed.length) return match;
    return {
      action: ACT.RAISE,
      amountTo: Math.min(L.maxRaiseTo, Math.max(L.minRaiseTo, Math.round(amount))),
    };
  };
  // Keep deeper stacks playable instead of racing other big stacks just
  // before the last three. The penalty is symmetric for all seats.
  const finalTable = n >= 4;
  const maxOpponent = Math.max(...opponents.map((p) => p.stack + p.street));
  const effective = Math.min(maxOpponent, L.maxRaiseTo);
  const depth = effective / bb;
  const risk = ctx.invested + call;
  const contestable =
    ctx.invested + opponents.reduce((sum, p) => sum + Math.min(p.committed, risk), 0) + ctx.deadMoney;
  const odds = call / (contestable + call || 1);
  const late = pos === 0 || (n > 3 && pos === n - 1);
  const tilt = (bot.aggr - 0.65) * 0.18;
  if (L.street === 'preflop') {
    const top = percentile[hole[0] * 52 + hole[1]];
    const pair = hole[0] % 13 === hole[1] % 13;
    const suited = Math.floor(hole[0] / 13) === Math.floor(hole[1] / 13);
    const open = opponents.some((p) => p.opened);
    const inPot = opponents.filter((p) => p.entered).length;
    const bbSeat = n === 2 ? pos === 1 : pos === 2;
    const left = pos >= 3 ? n - pos + 2 : pos === 0 ? Math.min(n - 1, 2) : 1;
    const width =
      n === 2
        ? 0.76
        : bbSeat
          ? 0.35
          : pos === 1
            ? 0.49
            : pos === 0
              ? 0.45
              : Math.max(0.15, 0.43 - 0.043 * (left - 2));
    if (!open) {
      const limit = Math.max(0.105, width + tilt - 0.045 * inPot - (finalTable && !late ? 0.055 : 0));
      if (top <= limit) {
        if (
          depth <= (finalTable ? 6 : 12) &&
          top <= Math.min(limit, 0.19 + 0.42 / Math.max(1, left) + 0.12 * (depth < 6))
        )
          return raise(effective);
        if (top < 0.11 || inPot < 2 || rng() < 0.5)
          return raise(((finalTable ? 2.05 : 2.35) + inPot * 1.1 + (bbSeat ? 0.55 : 0)) * bb);
      }
      if (odds <= 0.12 || (depth > 18 && (pair || (suited && top < 0.38)) && odds <= 0.26)) return match;
      return pass;
    }
    const huge = price > 7 * bb || call >= stack * 0.5;
    const reraised = paid > bb;
    const headsUp = n === 2;
    const widen = headsUp ? 0.12 : late ? 0.035 : 0;
    if (huge || reraised || depth <= 12) {
      const short = Math.max(0, 12 - depth) / 12;
      const limit =
        (depth > 22 ? 0.03 : 0.08) +
        widen +
        short * (headsUp ? 0.52 : 0.29) +
        (odds < 0.23 ? 0.15 : 0) +
        (odds < 0.12 ? 0.27 : 0);
      if (finalTable) {
        const defend =
          (depth > 30 ? 0.024 : depth > 12 ? 0.044 : 0.083) + short * 0.19 + (odds < 0.19 ? 0.1 : 0);
        if (top < 0.013 || (depth < 12 && top <= defend * 0.5))
          return raise(depth > 30 ? price * 2.35 : effective);
        if (top <= defend || odds < 0.1) return match;
        return pass;
      }
      if (top <= limit * 0.55) return raise(effective);
      if (top <= limit || (pair && odds < 0.28) || odds < 0.08) return match;
      return pass;
    }
    if (top < (finalTable ? 0.032 : 0.048) + widen * 0.42)
      return raise(depth <= 22 ? effective : price * (late ? 3 : 3.65));
    if (
      top < 0.13 + widen + (bbSeat ? 0.11 : 0) + tilt ||
      (pair && call < effective * 0.07) ||
      (suited && odds < 0.23 && top < 0.42) ||
      odds < 0.12
    )
      return match;
    return pass;
  }
  const eq = projectedEquity(ctx, rng, rank);
  const multi = opponents.length > 1;
  const river = L.street === 'river';
  const bet = (f) => raise(effective - price < L.pot * f * 1.28 ? effective : price + f * (L.pot + call));
  if (!call) {
    if (finalTable && eq > 0.8) return bet(0.5);
    if (eq > 0.82) return bet(river ? 0.92 : 0.74);
    if (eq > (finalTable ? 0.68 : multi ? 0.56 : 0.62) - tilt) return bet(finalTable ? 0.34 : 0.5);
    const lead = ctx.aggressorId === ctx.playerId;
    if (
      !multi &&
      depth > 3 &&
      eq < 0.44 &&
      (late || lead) &&
      rng() < (river ? 0.1 : lead ? 0.33 : 0.2) + tilt
    )
      return bet(0.43);
    return check;
  }
  if (finalTable) {
    if (eq > 0.94 && backed.length && price < effective * 0.35) return bet(0.62);
    const danger = Math.min(1, call / stack);
    return eq >= odds + (river ? 0.035 : 0.09) + danger * 0.16 + (multi ? 0.04 : 0) ? match : fold;
  }
  if (eq > 0.84 && backed.length) return bet(0.82);
  if (eq > 0.7 && !multi && call <= 0.42 * L.pot && rng() < 0.52 + tilt) return bet(0.64);
  const buffer = (river ? 0 : 0.042) + (multi ? 0.035 : 0) + (call >= stack * 0.75 ? 0.04 : 0);
  return eq >= odds + buffer ? match : fold;
}
