// Preflop play for deep cash tables. Every decision starts from the range the
// player holds at that point, then keeps the share of it that the price and the
// position call for. A fixed hand cut-off folds far too often to re-raises.
//
// Hand orders are logistic fits to the solver-labelled PokerBench training
// split (Apache-2.0, arXiv 2501.08328). Seat widths follow published six-max
// charts, a little wider for 150 BB without rake. See lab/eval/README.md.
import { ACT } from './engine.mjs';

const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
// high, low, pair, pair rank, suited, connected, ace, suited wheel ace, both ten or higher
const fits = {
  open: [2.03, 3.73, 5.19, 3.19, 2.32, 0.35, 1.87, 0.96, 1.97],
  blind: [-0.43, 1.19, 2.81, 1.94, 1.49, 0.43, 1.17, 1.25, 2.34],
  seat: [0.13, 2.09, 3.6, 4.33, 2.02, 0.72, 1.87, 2.17, 3.13],
  three: [-0.19, 1.79, 2.99, 4.79, 2.18, 0.28, 1.81, 0.47, 2.73],
  four: [-0.44, 1.3, 1.93, 5.67, 2.75, 1.55, 1.59, 1.75, 0.94],
};
const classes = [];
for (let hi = 0; hi < 13; hi++)
  for (let lo = 0; lo <= hi; lo++)
    for (const suited of hi === lo ? [false] : [true, false]) {
      const pair = hi === lo;
      const x = [
        pair ? 0 : hi / 12, pair ? 0 : lo / 12, +pair, pair ? hi / 12 : 0, +suited,
        pair ? 0 : Math.max(0, 4 - hi + lo) / 3, +(hi === 12 && !pair), +(suited && hi === 12 && lo <= 3),
        +(!pair && lo >= 8),
      ];
      const c = { hi, lo, suited, pair, combos: pair ? 6 : suited ? 4 : 12 };
      c.wheel = suited && hi === 12 && lo <= 3;
      c.top = (pair && hi >= 10) || (hi === 12 && lo === 11);
      c.score = Object.fromEntries(Object.entries(fits).map(([k, w]) => [k, w.reduce((s, v, i) => s + v * x[i], 0)]));
      classes.push(c);
    }
// rank: share of all hands that are better, counting half of the class itself.
for (const k of Object.keys(fits)) {
  let seen = 0;
  for (const c of classes.slice().sort((a, b) => b.score[k] - a.score[k])) {
    (c.rank ??= {})[k] = (seen + c.combos / 2) / 1326;
    seen += c.combos;
  }
}
const classOf = ([a, b]) => {
  const hi = Math.max(a % 13, b % 13), lo = Math.min(a % 13, b % 13);
  const suited = hi !== lo && ((a / 13) | 0) === ((b / 13) | 0);
  return classes.find((c) => c.hi === hi && c.lo === lo && c.suited === suited);
};
const mass = (weight) => classes.reduce((s, c) => s + c.combos * weight(c), 0) / 1326;
// Position of a hand inside a weighted range: 0 is the best hand, 1 the worst.
function within(range, order, hand) {
  let all = 0, better = 0;
  for (const c of classes) {
    const w = c.combos * range(c);
    all += w;
    if (c.rank[order] < hand.rank[order]) better += w;
    else if (c === hand) better += w / 2;
  }
  return all ? better / all : 0;
}

// Opening width by the number of players still to act.
const opens = [0, 0.46, 0.46, 0.3, 0.23, 0.18, 0.15, 0.13, 0.115, 0.105];
export const seatWidth = (pos, n) =>
  n === 2 ? 0.82 : opens[pos === 0 ? 2 : pos === 1 ? 1 : pos === 2 ? 1 : Math.min(9, n - pos + 2)];
const openRange = (width) => (c) => +(c.rank.open < width);
// Three-bets mix strong hands with suited hands that are just too weak to call.
function threeRange(share, order) {
  const value = 0.62 * share;
  const bluffs = (c) => c.rank[order] >= value && c.suited &&
    (c.wheel || (c.rank[order] > share && c.rank[order] < share + 0.13));
  const often = Math.min(0.8, (0.38 * share) / mass((c) => +bluffs(c)));
  return (c) => (c.rank[order] < value ? 1 : bluffs(c) ? often : 0);
}
const threeShare = (style, width) => style.three * clamp(width / 0.34, 0.4, 1.7);

// Likely share of all hands an opponent holds, judged by seat, habits and raises.
export function rangeWidth(p, line, n) {
  const mine = line.filter((a) => a.id === p.id && !a.cards);
  const before = (a) => line.filter((b) => !b.cards && b.kind === 'bet').indexOf(a);
  const level = Math.max(-1, ...mine.filter((a) => a.kind === 'bet').map(before));
  const width = clamp(seatWidth(p.pos, n) * clamp(p.pfr / 0.2, 0.7, 1.7), 0.08, 0.92);
  if (level >= 2) return 0.05;
  if (level === 1) return clamp(p.rethree * 1.8, 0.1, 0.4);
  const raises = line.filter((a) => !a.cards && a.kind === 'bet').length;
  if (level === 0) return raises > 1 ? width * 0.5 : width;
  const called = mine.some((a) => a.kind === 'call');
  if (!called) return 1;
  return raises > 1 ? 0.14 : raises ? (p.pos === 2 ? 0.55 : 0.25) : clamp(p.vpip, 0.35, 0.9);
}

const soft = (x, width) => 1 / (1 + (x / width) ** 7);
// How likely a player holds each starting hand after the preflop betting.
// `style` is only known for the player who asks. Others are judged by habits.
export function preflopWeights(p, ctx, style) {
  const n = ctx.numPlayers, line = ctx.publicLine.filter((a) => !a.cards);
  const raises = line.filter((a) => a.kind === 'bet');
  const mine = line.filter((a) => a.id === p.id);
  const levels = raises.flatMap((a, i) => (a.id === p.id ? [i] : []));
  const called = mine.at(-1)?.kind === 'call';
  const busy = style ? style.open * 1.08 : clamp(p.pfr / 0.2, 0.6, 2.2);
  const loose = style ? 0.62 + 0.4 * style.defend : clamp(p.vpip / 0.27, 0.7, 2.4);
  const width = clamp(seatWidth(p.pos, n) * busy, 0.05, 0.95);
  const bigBlind = p.pos === (n === 2 ? 1 : 2);
  const order = bigBlind || (p.pos === 1 && n > 2) ? 'blind' : 'seat';
  const opener = raises.length && raises[0].pos != null ? seatWidth(raises[0].pos, n) : 0.3;
  const share = style ? threeShare(style, opener) : clamp(p.rethree * (opener / 0.3), 0.03, 0.45);
  let f;
  if (!raises.length) {
    f = mine.some((a) => a.kind === 'call') ? (c) => soft(c.rank.blind, clamp(0.5 * loose, 0.3, 0.9)) * (c.rank.open < 0.06 ? 0.3 : 1)
      : (c) => (c.rank.open < 0.15 ? 0.3 : 1);
  } else if (!levels.length) {
    const keep = raises.length > 1 ? 0.1 * loose
      : bigBlind ? clamp((0.3 + 0.68 * opener) * loose, 0.15, 0.92) : clamp((0.42 * opener + 0.05) * loose, 0.07, 0.85);
    f = (c) => soft(c.rank[order], keep) * (c.rank[order] < 0.6 * share ? 0.22 : 1);
  } else if (levels.at(-1) === 0) {
    f = (c) => soft(c.rank.open, width);
    if (called) f = (c) => soft(c.rank.open, width) * soft(c.rank.three, 0.52 * width) * (c.rank.three < 0.07 * width ? 0.35 : 1);
  } else if (levels.at(-1) === 1) {
    const three = threeRange(clamp(share, 0.03, 0.45), order);
    f = (c) => three(c) + 0.02 * soft(c.rank[order], 0.4);
    if (called) f = (c) => (three(c) + 0.01) * soft(c.rank.four, 0.55 * share) * (c.pair && c.hi >= 11 ? 0.4 : 1);
  } else f = (c) => soft(c.rank.four, 0.035) + (c.wheel ? 0.3 : 0);
  const table = new Map(classes.map((c) => [c.hi * 26 + c.lo * 2 + +c.suited, f(c) + 0.0015]));
  return (a, b) => {
    const x = a % 13, y = b % 13;
    return table.get(Math.max(x, y) * 26 + Math.min(x, y) * 2 + +(x !== y && ((a / 13) | 0) === ((b / 13) | 0)));
  };
}

export function cashPreflop(ctx, t) {
  const { s, arch, rng, opp, trend, effective, canRaise, price, paid } = t;
  const { callAmt: call, bb, pot } = ctx.legal;
  const { numPlayers: n, posFromButton: pos } = ctx;
  const hand = classOf(ctx.hole);
  const line = ctx.publicLine.filter((a) => !a.cards);
  const raises = line.filter((a) => a.kind === 'bet');
  const mine = raises.filter((a) => a.id === ctx.playerId).length;
  const last = (x) => (x === 0 ? n : x);
  const ownWidth = clamp(seatWidth(pos, n) * s.open * 1.08, 0.06, 0.9);
  // A little noise keeps the edge of a range from being a hard line.
  const blur = 1 + (rng() - 0.5) * 0.16;
  const choice = (action, why, amountTo) => ({ action, why, ...(amountTo ? { amountTo } : {}) });
  const match = (why) => choice(call ? ACT.CALL : ACT.CHECK, why);
  const pass = (why) => choice(call ? ACT.FOLD : ACT.CHECK, why);
  const raise = (x, why) => canRaise
    ? choice(ACT.RAISE, why, Math.min(ctx.legal.maxRaiseTo, Math.max(ctx.legal.minRaiseTo,
      Math.round(x > effective * 0.42 ? effective : x))))
    : match(why);

  if (!raises.length) {
    const limps = opp.filter((p) => p.entered).length;
    const width = pos === 2 && n > 2 ? 0.22 * s.open : ownWidth + trend * 0.6;
    const r = hand.rank.open * blur;
    if (r < width * 0.8 ** limps) {
      if (arch === 'station' && n > 2 && (limps || pos === 1) && r > 0.16 && rng() < 0.6) return match('defend');
      const size = (pos === 1 || pos === 2 ? 2.7 : 2.2) + 0.6 * (s.size - 0.5) + limps;
      return raise(size * bb, limps ? 'isolate' : pos === 0 || pos === 1 ? 'steal' : 'open');
    }
    if (limps && hand.rank.blind < 0.3 * s.defend && call <= bb) return match('price');
    return pass('discipline');
  }

  const villain = opp.find((p) => p.id === raises.at(-1).id);
  // The aggressor may already be all-in, but never folded.
  if (!villain) return pass('discipline');
  const inPosition = last(pos) > last(villain.pos);
  const prior = line.filter((a) => a.id === villain.id && a !== raises.at(-1)).at(-1)?.to ??
    (villain.pos === (n === 2 ? 0 : 1) ? bb / 2 : villain.pos === (n === 2 ? 1 : 2) ? bb : 0);
  const risk = Math.max(bb, raises.at(-1).to - prior);
  // Share of our range that must continue before any two cards can attack it.
  const needed = clamp((pot - risk) / pot, 0, 0.8);
  const crowd = opp.filter((p) => p.entered).length > 1;
  const loose = 0.62 + 0.4 * s.defend;
  const bigBlind = pos === (n === 2 ? 1 : 2);
  const order = bigBlind || (pos === 1 && n > 2) ? 'blind' : 'seat';
  const opener = raises.length > 1 ? opp.find((p) => p.id === raises[0].id) : villain;
  const width = opener
    ? clamp(seatWidth(opener.pos, n) * clamp(opener.pfr / 0.2, 0.7, 1.7), 0.08, 0.92)
    : ownWidth;
  const share = threeShare(s, width) * (n === 2 ? 0.8 : order === 'seat' ? 1.2 : 1);
  // Facing an all-in there is no later street to fold on.
  const closing = villain.stack === 0 ? 1.45 : 1;

  if (raises.length === 1) {
    const size = price / bb;
    const big = bigBlind
      ? clamp((0.3 + 0.68 * width) * (1.4 - 0.18 * size), 0.1, 0.76) * (0.55 + 0.45 * s.defend)
      : ((order === 'blind' ? 0.33 : 0.42) * width + 0.05) * clamp(1.25 - 0.1 * size, 0.35, 1.05) * loose;
    const keep = clamp(crowd ? big * 0.85 : big, 0.035, 0.85);
    const attack = threeRange(share * (crowd ? 1.15 : 1) * clamp(1 + trend, 0.8, 1.2), order);
    if (size < 12 && rng() < attack(hand))
      return raise(price * (inPosition ? 3.1 : 3.9) + (opp.filter((p) => p.entered).length - 1) * price, 'reraise');
    if (hand.top || hand.rank[order] * blur < keep) return match('defend');
    return pass('discipline');
  }

  // How often this opponent re-raises moves the answer, as it does for people.
  const adapt = clamp(1 + (villain.rethree - 0.1) * 2.2, 0.85, 1.45);
  if (mine && raises.length === 2) {
    const at = within(openRange(ownWidth), 'three', hand) * blur;
    const keep = clamp(needed * (inPosition ? 1.45 : 1.25) * loose * adapt * (crowd ? 0.88 : 1), 0.03, 0.8);
    const attack = (inPosition ? 0.1 : 0.14) * Math.sqrt(s.three / 0.105) * adapt;
    if (at < attack * 0.65 && rng() < 0.85) return raise(price * (inPosition ? 2.25 : 2.5), 'commit');
    if (hand.wheel && price < 16 * bb && rng() < s.bluff * 1.6) return raise(price * 2.25, 'reraise');
    return hand.top || at < keep ? match('defend') : pass('discipline');
  }
  if (mine && raises.length === 3) {
    const at = within(threeRange(share, order), 'four', hand) * blur;
    const keep = clamp(needed * (inPosition ? 1.2 : 1.1) * loose * adapt * closing, 0.05, 0.85);
    if (hand.pair && hand.hi >= 11 && rng() < 0.6) return raise(price * 2.2, 'commit');
    return at < keep ? match('defend') : pass('discipline');
  }
  // Cold, or after a fifth bet: only hands that can stand a very strong range.
  const deep = raises.length > 2;
  const keep = deep ? clamp(0.07 * needed * loose * closing, 0.016, 0.045)
    : paid > bb ? needed * 0.3 * loose : clamp(0.05 * loose * adapt, 0.03, 0.08) * (call < 5 * bb ? 1.5 : 1);
  if (hand.rank.four < (deep ? 0.01 : 0.02) && rng() < 0.7) return raise(price * 2.25, 'commit');
  return hand.rank.four * blur < keep ? match('defend') : pass('discipline');
}
