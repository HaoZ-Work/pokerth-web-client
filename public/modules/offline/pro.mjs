// The strongest opponent: a solver on the river once two players are left,
// rules everywhere else. The turn can be solved too, but 5,100 deals showed no
// clear gain over the river alone for four times the time, so it is off.
import { ACT } from './engine.mjs';
import { masterDecision, observed, styles } from './master.mjs';
import { preflopWeights } from './preflop.mjs';
import { pairIndex, solve } from './solver.mjs';

const streets = { turn: 4, river: 5 };
// Share of holdings that beat this one on a board, and flush draws.
function shape(board, rank) {
  const used = new Set(board), list = [];
  for (let a = 1; a < 52; a++)
    for (let b = 0; b < a; b++)
      if (!used.has(a) && !used.has(b)) list.push({ i: pairIndex(a, b), v: rank([a, b, ...board]), a, b });
  list.sort((x, y) => x.v - y.v);
  const place = new Float32Array(1326).fill(1), draw = new Uint8Array(1326);
  const suits = [0, 0, 0, 0];
  board.forEach((c) => suits[(c / 13) | 0]++);
  for (let k = 0; k < list.length; ) {
    let e = k;
    while (e < list.length && list[e].v === list[k].v) e++;
    for (let j = k; j < e; j++) place[list[j].i] = (k + e) / 2 / list.length;
    k = e;
  }
  for (const { i, a, b } of list) {
    const s = (a / 13) | 0, t = (b / 13) | 0;
    if (board.length < 5 && (suits[s] + 1 + +(s === t) === 4 || suits[t] + 1 + +(s === t) === 4)) draw[i] = 1;
  }
  return { place, draw };
}
// What an action on an earlier street says about a holding.
function told(move, raise, x, draw) {
  if (move.kind === 'bet') {
    if (raise) return x < 0.1 ? 1 : draw ? 0.4 : x < 0.25 ? 0.3 : 0.06;
    const big = move.size > 0.6;
    return x < 0.12 ? 1 : x < 0.3 ? (big ? 0.6 : 0.85) : draw ? 0.75 : x < 0.55 ? (big ? 0.25 : 0.45) : 0.38;
  }
  if (move.kind === 'call') {
    const big = move.size > 0.3;
    return x < 0.06 ? 0.6 : x < (big ? 0.35 : 0.5) ? 1 : draw ? 0.95 : x < (big ? 0.5 : 0.7) ? 0.45 : 0.08;
  }
  return x < 0.12 ? 0.45 : x < 0.3 ? 0.7 : 1;
}
export function publicRange(p, ctx, rank, style, cache) {
  const before = preflopWeights(p, ctx, style);
  const out = new Float64Array(1326);
  const now = ctx.board.length;
  const moves = ctx.publicLine.filter((a) => a.id === p.id && a.cards > 0 && a.cards < now && a.kind !== 'fold');
  for (let a = 1; a < 52; a++)
    for (let b = 0; b < a; b++) {
      const i = pairIndex(a, b);
      let w = before(a, b);
      for (const m of moves) {
        const s = (cache[m.cards] ??= shape(ctx.board.slice(0, m.cards), rank));
        w *= told(m, m.faced && m.kind === 'bet', s.place[i], s.draw[i]);
      }
      out[i] = w;
    }
  return out;
}
// The solver question for a turn or river decision between two players.
export function question(ctx, arch, rank) {
  const { legal: L, board, numPlayers: n } = ctx;
  if (streets[L.street] !== board.length || ctx.opponents.length !== 1) return null;
  const villain = observed(ctx)[0];
  if (!villain.stack && !L.callAmt) return null;
  const line = ctx.publicLine.filter((a) => a.cards === board.length && (a.id === ctx.playerId || a.id === villain.id));
  // Somebody else already acted on this street: the tree would not match.
  if (ctx.publicLine.some((a) => a.cards === board.length && a.id !== ctx.playerId && a.id !== villain.id && a.kind === 'bet')) return null;
  const last = (pos) => (pos === 0 ? n : pos);
  const mineFirst = last(ctx.posFromButton) < last(villain.pos);
  const paid = L.maxRaiseTo - ctx.stack;
  const seats = ctx.publicLine.map((a) => ({ ...a, pos: a.id === ctx.playerId ? ctx.posFromButton : a.id === villain.id ? villain.pos : null }));
  const view = { ...ctx, publicLine: seats };
  const cache = {};
  const ranges = [publicRange({ id: ctx.playerId, pos: ctx.posFromButton }, view, rank, styles[arch], cache),
    publicRange(villain, view, rank, null, cache)];
  const own = pairIndex(...ctx.hole);
  // Never leave out the hand that is actually held.
  ranges[0][own] = Math.max(ranges[0][own], 0.2 * Math.max(...ranges[0]));
  let high = 0;
  const path = line.map((a) => {
    const kind = a.kind === 'bet' ? 'raise' : a.kind;
    if (kind === 'raise') high = a.to;
    return { kind, to: a.to };
  });
  const me = mineFirst ? 0 : 1;
  return {
    me, board: board.slice(), pot: L.pot - paid - villain.street, min: L.bb,
    stack: Math.min(ctx.stack + paid, villain.stack + villain.street),
    ranges: mineFirst ? ranges : ranges.reverse(), path, paid, high,
  };
}
export const limits = {
  river: { iterations: 80, budget: 500 },
  turn: { iterations: 80, budget: 1100, sizes: [0.5, 1.1], raises: [1], maxRaises: 2, rivers: 5, trim: 0.12 },
};
// A decision in two steps, so the page can solve in a worker. All random
// numbers are drawn here. `job` is plain data, `finish` turns the solved
// probabilities into an action and falls back to the rules without them.
export function proPlan(ctx, arch, rng, rank) {
  const fallback = masterDecision(ctx, arch, rng, rank);
  const q = proDecision.streets.includes(ctx.legal.street) && question(ctx, arch, rank);
  if (!q || q.stack <= 0 || q.pot <= 0) return { fallback };
  const seed = Math.floor(rng() * 2 ** 31), draw = rng();
  return {
    fallback,
    job: { ...q, ...limits[ctx.legal.street], seed, hole: ctx.hole.slice() },
    finish: (plan) => (plan ? choose(plan, draw, ctx) : fallback),
  };
}
export function answer(job, rank) {
  const r = solve({ ...job, rank });
  return r.node.player === job.me ? r.strategy(...job.hole) : null;
}
function choose(plan, draw, { legal, opponents }) {
  // Leave out choices the solver has nearly ruled out.
  const good = plan.filter((a) => a.p > 0.04);
  let x = draw * good.reduce((s, a) => s + a.p, 0), pick = good.at(-1);
  for (const a of good) { x -= a.p; if (x <= 0) { pick = a; break; } }
  if (pick.kind === 'fold') return { action: ACT.FOLD, why: 'solver' };
  if (pick.kind !== 'raise' || !legal.canRaise)
    return { action: legal.callAmt ? ACT.CALL : ACT.CHECK, why: 'solver' };
  const top = Math.min(legal.maxRaiseTo, opponents[0].stack + opponents[0].street);
  return { action: ACT.RAISE, why: 'solver',
    amountTo: Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Math.min(top, pick.to))) };
}
export function proDecision(ctx, arch, rng, rank) {
  const plan = proPlan(ctx, arch, rng, rank);
  return plan.job ? plan.finish(answer(plan.job, rank)) : plan.fallback;
}
proDecision.streets = ['river'];
