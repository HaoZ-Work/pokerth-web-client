// Pure local policy. No table reference, player identities, hidden cards or deck RNG.
import { ACT } from './engine.mjs';
import { matrix, widths } from './ranges.mjs';
import { cashPreflop, rangeWidth } from './preflop.mjs';

export const styles = {
  rock: {
    title: '稳健型',
    desc: '前位精选，强牌取值，少做大额诈唬',
    open: 0.7,
    defend: 0.7,
    three: 0.063,
    pressure: 0.39,
    bluff: 0.13,
    size: 0.62,
  },
  tag: {
    title: '紧凶型',
    desc: '重视位置，主动再加注，持续施压',
    open: 0.92,
    defend: 0.88,
    three: 0.105,
    pressure: 0.57,
    bluff: 0.24,
    size: 0.56,
  },
  lag: {
    title: '松凶型',
    desc: '后位宽开，主动抢盲，更多半诈唬',
    open: 1.28,
    defend: 1.2,
    three: 0.145,
    pressure: 0.7,
    bluff: 0.36,
    size: 0.46,
  },
  station: {
    title: '防守型',
    desc: '宽跟注，控制底池，河牌抓诈唬',
    open: 1.06,
    defend: 1.6,
    three: 0.059,
    pressure: 0.42,
    bluff: 0.1,
    size: 0.42,
  },
  maniac: {
    title: '高压型',
    desc: '频繁反加，极化大注，对弃牌多的玩家持续施压',
    open: 1.15,
    defend: 1.05,
    three: 0.19,
    pressure: 0.79,
    bluff: 0.43,
    size: 0.81,
  },
};
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
function preflop(a, b) {
  const lo = Math.min(a % 13, b % 13),
    hi = Math.max(a % 13, b % 13);
  return matrix[((a / 13) | 0) === ((b / 13) | 0) ? lo * 13 + hi : hi * 13 + lo];
}
function equity(row, w) {
  if (w <= widths[0]) return row[1];
  for (let i = 1; i < widths.length; i++)
    if (w <= widths[i]) {
      const f = (w - widths[i - 1]) / (widths[i] - widths[i - 1]);
      return row[i] * (1 - f) + row[i + 1] * f;
    }
  return row.at(-1);
}

// Reweight candidate holdings by the action on the street where it happened.
// Historical observations are shrunk toward a prior for short tournaments.
function weight(r, top, board, rank, a, b) {
  const width = r.width ?? (r.opened ? clamp(r.pfr * 1.25, 0.1, 0.78) : r.entered ? clamp(r.vpip + 0.1, 0.22, 0.93) : 1);
  let w = 0.035 + 0.965 / (1 + (top / width) ** 3);
  for (const z of r.line) {
    if (!z.cards || z.kind === 'fold') continue;
    const value = rank([a, b, ...board.slice(0, z.cards)]);
    const made = value <= 3325 ? 1 : value <= 5000 ? 0.76 : value <= 6185 ? 0.34 : 0.08;
    if (z.kind === 'bet') w *= 0.11 + Math.min(0.4, r.aggression * 0.42) + made * (z.size > 0.6 ? 1.8 : 1);
    else if (z.kind === 'call') w *= 0.25 + made;
    else if (z.kind === 'check') w *= 1 - 0.36 * made;
  }
  return w;
}
function riverEquity(ctx, r, rank) {
  const known = new Set([...ctx.board, ...ctx.hole]);
  const mine = rank([...ctx.hole, ...ctx.board]);
  let sum = 0,
    n = 0;
  for (let a = 1; a < 52; a++)
    if (!known.has(a)) {
      for (let b = 0; b < a; b++)
        if (!known.has(b)) {
          const w = weight(r, preflop(a, b)[0], ctx.board, rank, a, b);
          const v = rank([a, b, ...ctx.board]);
          n += w;
          sum += w * (v > mine ? 1 : v === mine ? 0.5 : 0);
        }
    }
  return sum / n;
}
function postflop(ctx, rivals, rng, rank) {
  const { board, hole } = ctx;
  if (board.length === 5 && rivals.length === 1) return riverEquity(ctx, rivals[0], rank);
  const known = new Set([...hole, ...board]);
  const deck = Array.from({ length: 52 }, (_, i) => i).filter((i) => !known.has(i));
  // Precompute a discrete likelihood distribution for each player, then
  // condition each draw on disjoint cards. No future board in the likelihood.
  const ranges = rivals.map((r) => {
    const cdf = [],
      pairs = [];
    let total = 0;
    for (const a of deck)
      for (const b of deck)
        if (a > b) {
          total += weight(r, preflop(a, b)[0], board, rank, a, b);
          cdf.push(total);
          pairs.push([a, b]);
        }
    return () => {
      let l = 0,
        h = cdf.length - 1;
      const x = rng() * total;
      while (l < h) {
        const mid = (l + h) >> 1;
        if (cdf[mid] < x) l = mid + 1;
        else h = mid;
      }
      return pairs[l];
    };
  });
  const samples = Math.ceil(760 / Math.sqrt(rivals.length));
  let sum = 0;
  const marked = new Uint16Array(52);
  for (let i = 1; i <= samples; i++) {
    const hands = [];
    for (const draw of ranges) {
      let pair,
        attempts = 0;
      do {
        pair = draw();
        if (++attempts > 48) {
          const free = deck.filter((c) => marked[c] !== i);
          const a = free.splice(Math.floor(rng() * free.length), 1)[0];
          pair = [a, free[Math.floor(rng() * free.length)]];
        }
      } while (marked[pair[0]] === i || marked[pair[1]] === i);
      marked[pair[0]] = marked[pair[1]] = i;
      hands.push(pair);
    }
    const full = board.slice();
    while (full.length < 5) {
      const c = deck[Math.floor(rng() * deck.length)];
      if (marked[c] !== i) {
        full.push(c);
        marked[c] = i;
      }
    }
    const mine = rank([...hole, ...full]);
    let split = 1;
    for (const hand of hands) {
      const v = rank([...hand, ...full]);
      if (v < mine) {
        split = 0;
        break;
      }
      if (v === mine) split++;
    }
    if (split) sum += 1 / split;
  }
  return sum / samples;
}

// Opponents with their public habits, shrunk toward a prior in short samples.
export function observed(ctx) {
  return ctx.opponents.map((p) => {
    const t = ctx.publicStats[p.id];
    return {
      ...p,
      line: ctx.publicLine.filter((x) => x.id === p.id),
      pfr: (t.raises + 2) / (t.hands + 10),
      vpip: (t.entered + 4) / (t.hands + 10),
      fold: (t.folds + 5) / (t.faced + 10),
      aggression: (t.bets + 2) / (t.post + 6),
      rethree: ((t.threes ?? 0) + 1.5) / ((t.spots ?? 0) + 15),
    };
  });
}
export function masterDecision(ctx, arch, rng, rank) {
  const s = styles[arch];
  const { legal: L, stack, numPlayers: n, posFromButton: pos, hole, board } = ctx;
  const { callAmt: call, bb, pot } = L;
  const paid = L.maxRaiseTo - stack,
    price = paid + call;
  const opp = observed(ctx);
  // Cash ranges follow the preflop action. A re-raiser is not any opener.
  if (ctx.cash) for (const p of opp) p.width = rangeWidth(p, ctx.publicLine, n);
  const effective = Math.min(L.maxRaiseTo, Math.max(...opp.map((p) => p.stack + p.street)));
  const protect = !ctx.cash && n >= 4;
  // A short remaining stack increases the elimination cost of a race
  // against another covering stack, especially at four players.
  const vulnerable =
    protect && opp.some((p) => p.stack + p.committed < Math.min(stack, 0.5 * stack + bb) * 0.85);
  const premium = protect ? (n === 4 ? 0.07 : n === 5 ? 0.045 : 0.025) + (vulnerable ? 0.045 : 0) : 0;
  const depth = effective / bb,
    facing = opp.find((p) => p.id === ctx.aggressorId);
  const risk = ctx.invested + call;
  const odds =
    call /
    (ctx.invested + opp.reduce((sum, p) => sum + Math.min(p.committed, risk), 0) + ctx.deadMoney + call || 1);
  const covered = opp.filter((p) => p.stack > 0);
  const canRaise = L.canRaise && covered.length > 0 && effective > price;
  const fold = covered.reduce((v, p) => v + p.fold, 0) / (covered.length || 1);
  const late = pos === 0 || (n > 3 && pos === n - 1),
    hu = n === 2,
    bbSeat = pos === (hu ? 1 : 2);
  const row = preflop(...hole),
    pair = hole[0] % 13 === hole[1] % 13;
  const suited = ((hole[0] / 13) | 0) === ((hole[1] / 13) | 0);
  const ace = hole.some((c) => c % 13 === 12);
  const top = row[0];
  const choice = (action, why, amountTo) => ({ action, why, ...(amountTo ? { amountTo } : {}) });
  const match = (why) => choice(call ? ACT.CALL : ACT.CHECK, why);
  const pass = (why) => choice(call ? ACT.FOLD : ACT.CHECK, why);
  const raise = (x, why) =>
    canRaise
      ? choice(
          ACT.RAISE,
          why,
          Math.min(L.maxRaiseTo, Math.max(L.minRaiseTo, Math.round(Math.min(x, effective)))),
        )
      : match(why);
  if (!board.length) {
    if (ctx.cash && depth > 20) {
      const trend = clamp((fold - 0.5) * 0.8, -0.13, 0.14);
      return cashPreflop(ctx, { s, arch, rng, opp, trend, effective, canRaise, price, paid });
    }
    const opened = opp.filter((p) => p.opened),
      limps = opp.filter((p) => p.entered && !p.opened).length;
    const first = !opened.length;
    const squeeze = limps > 0;
    const trend = clamp((fold - 0.5) * 0.8, -0.13, 0.14);
    if (first) {
      const playersBehind = pos >= 3 ? n - pos + 2 : pos === 0 ? Math.min(n - 1, 2) : 1;
      const base = hu
        ? 0.91
        : bbSeat
          ? 0.35
          : pos === 1
            ? 0.71
            : pos === 0
              ? 0.62
              : Math.max(0.15, 0.55 - 0.058 * (playersBehind - 2));
      const widen = hu ? 0.45 + 0.55 * s.open : s.open;
      const width = clamp(base * widen + trend - 0.092 * limps - (protect && !late ? 0.063 : 0), 0.095, 0.98);
      if (depth < (protect ? 4 : 11)) {
        const shove = clamp(
          (hu ? 0.78 : pos === 1 ? 0.64 : pos === 0 ? 0.47 : 0.19 + 0.32 / playersBehind) +
            trend -
            0.065 * limps +
            0.13 * (depth < 5),
          0.12,
          0.98,
        );
        if (top < shove * (0.8 + 0.2 * s.open) - (protect ? 0.1 : 0) || (odds < 0.12 && call > 0))
          return raise(effective, 'short');
        if (call > 0 && odds < 0.23 && top < 0.63) return match('price');
        return pass('discipline');
      }
      if (top <= width || (pair && depth > 28 && late)) {
        if (arch === 'station' && (squeeze || pos === 1) && top > 0.16 && rng() < 0.66)
          return match('defend');
        const size =
          bb *
          ((hu || late || protect ? 2.02 : 2.24) +
            0.75 * limps +
            (bbSeat ? 0.35 : 0) +
            0.32 * (s.size - 0.5));
        return raise(size, squeeze ? 'isolate' : late || pos === 1 ? 'steal' : 'open');
      }
      if (odds <= 0.12 || (squeeze && depth > 22 && (pair || (suited && top < 0.44)) && odds < 0.26))
        return match('price');
      return pass('discipline');
    }
    const reraised = paid > bb || opened.length > 1;
    const big = price > 6 * bb || call >= stack * 0.41;
    const pressure = facing?.pfr ?? 0.2;
    const multiple = opp.filter((p) => p.entered).length > 1;
    if (big || reraised || depth < (protect ? 8 : 12)) {
      const w = clamp(
        (reraised ? 0.06 : depth <= 6 ? 0.55 : depth <= 12 ? 0.3 : depth <= 22 ? 0.13 : 0.055) *
          (hu ? 1.6 : 1) +
          (pressure - 0.2) * 0.5,
        0.025,
        0.9,
      );
      const eq = equity(row, w);
      const buffer =
        (multiple ? 0.085 : 0) +
        (protect ? 0.054 : 0.01) +
        (call >= stack * 0.7 ? 0.019 : 0) +
        (s.defend < 1 ? 0.012 : 0);
      if (protect && depth > 3) {
        const strong = top < (depth > 24 ? 0.008 : 0.022);
        if (strong) return raise(depth > 25 ? price * 2.15 : effective, 'commit');
        if (call > stack * 0.22 && pressure < 0.4 && top > (depth > 18 ? 0.034 : depth > 8 ? 0.057 : 0.145))
          return pass('discipline');
        if ((top < 0.13 && eq > odds + buffer + premium + 0.045) || odds < 0.09) return match('price');
        return pass('discipline');
      }
      if (top < 0.018 || (eq > 0.6 && top < 0.16) || (depth < 10 && eq > 0.49 && canRaise && !multiple))
        return raise(effective, 'commit');
      if (eq > odds + buffer && (!canRaise || top < (hu ? 0.39 : 0.18) || depth < 11 || odds < 0.21))
        return match('price');
      return pass('discipline');
    }
    const three = s.three * (hu ? 1.7 : bbSeat ? 1.25 : 1) + trend * 0.4;
    if (top < 0.06 || top < three || ((ace || suited) && top < 0.47 && rng() < s.bluff * (hu ? 1 : 0.68))) {
      if (protect && depth < 25 && top > 0.036)
        return top < 0.16 || odds < 0.19 ? match('defend') : pass('discipline');
      return raise(
        depth <= (protect ? 12 : 20)
          ? effective
          : price * (protect ? 2.5 : late ? 3.2 : 3.7) + limps * price * 0.6,
        'reraise',
      );
    }
    const defend = (hu ? 0.5 : bbSeat ? 0.33 : late ? 0.22 : 0.15) * s.defend * (protect ? 0.77 : 1);
    if (top < defend || (pair && call < effective * 0.08) || (odds < 0.22 && suited) || odds < 0.12)
      return match('defend');
    return pass('discipline');
  }
  const eq = postflop(ctx, opp, rng, rank);
  const river = board.length === 5,
    multi = opp.length > 1;
  const bet = (f, why) => {
    if (protect || (ctx.cash && river && eq < 0.85)) f *= 0.64;
    return raise(price + f * (pot + call) > effective * 0.78 ? effective : price + f * (pot + call), why);
  };
  const hasLead = ctx.playerId === ctx.aggressorId;
  const draws =
    !river &&
    hole.some((c) => [...hole, ...board].filter((d) => ((d / 13) | 0) === ((c / 13) | 0)).length === 4);
  const weak = fold - 0.5;
  if (!call) {
    if (eq > (multi ? 0.56 : 0.71)) return bet(eq > 0.85 && river ? 1.05 : s.size, 'value');
    if (eq > (multi ? 0.48 : ctx.cash && river ? 0.61 : 0.57) && rng() < s.pressure)
      return bet(0.39, 'thin');
    if (!multi && covered.length && depth > 2) {
      const freq = (hasLead || late ? s.pressure : s.bluff) + weak * 1.1;
      if (draws && rng() < freq + 0.24) return bet(0.54, 'draw');
      if (eq < 0.5 && rng() < (river ? s.bluff + weak : freq))
        return bet(board.length === 3 ? 0.38 : s.size, 'bluff');
    }
    return pass('control');
  }
  if (eq > (protect || (ctx.cash && river) ? 0.96 : multi ? 0.78 : 0.83) && canRaise) return bet(s.size, 'value');
  if (draws && !multi && eq > 0.35 && canRaise && rng() < s.bluff && price < effective * 0.23)
    return bet(0.65, 'draw');
  const riskTax =
    (call / stack) * (protect ? 0.19 : 0.08) +
    (multi ? 0.05 : 0) +
    (river ? 0 : 0.048) +
    // Discount marginal bluff catchers a little on the river. A larger factor
    // fits PokerBench better, but then any two cards profit from a pot-sized
    // bluff. Check lab/eval/bluff.mjs before changing it.
    (protect ? 0.061 : ctx.cash && river ? 0.2 * odds : 0);
  const threshold =
    odds +
    riskTax +
    premium * (0.65 + call / stack) +
    (0.38 - (facing?.aggression ?? 0.33)) * 0.18 +
    (1 - s.defend) * 0.045;
  return eq >= threshold ? match('price') : pass('discipline');
}
