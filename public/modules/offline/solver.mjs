// Two-player turn and river solver. Pure function of public information:
// board, pot, stacks, two weighted ranges and the betting so far. It runs
// discounted counterfactual regret minimisation from the start of the street,
// so the answer is a balanced strategy for every hand the player could hold.
const MAX = 1e-9;

// Betting tree. `to` is the chips a player has put in on this street.
export function buildTree({ pot, stack, sizes, raises, maxRaises, path = [], river = false, min = 1 }) {
  let count = 0;
  const jam = (x) => Math.min(stack, Math.max(1, Math.round(x)));
  function node(player, to, aggressor, number, checked, step, onPath, lastRaise) {
    const facing = to[1 - player] - to[player];
    const actions = [];
    const push = (kind, amount) => {
      if (!actions.some((a) => a.kind === kind && a.to === amount)) actions.push({ kind, to: amount });
    };
    if (facing) push('fold', to[player]);
    push(facing ? 'call' : 'check', to[1 - player]);
    const live = Math.min(stack, to[1 - player]) < stack;
    if (live && number < maxRaises) {
      const total = pot + 2 * to[1 - player];
      for (const f of facing ? raises : sizes) {
        let x = jam(to[1 - player] + f * total);
        if (x > stack * 0.72) x = stack;
        if (x === stack || x - to[1 - player] >= Math.max(min, lastRaise)) push('raise', x);
      }
    }
    // Real bet sizes join the tree where they were made.
    const taken = onPath ? path[step] : null;
    if (taken) push(taken.kind, taken.kind === 'raise' ? jam(taken.to) : taken.kind === 'fold' ? to[player] : to[1 - player]);
    const self = { type: 'act', player, actions, id: count++, children: [] };
    for (const a of actions) {
      const next = to.slice();
      next[player] = a.to;
      const follow = !!taken && taken.kind === a.kind && (a.kind !== 'raise' || a.to === jam(taken.to));
      let child;
      if (a.kind === 'fold') child = { type: 'fold', winner: 1 - player, to: to.slice() };
      else if (a.kind === 'call' || (a.kind === 'check' && checked)) child = { type: river ? 'show' : 'deal', to: next };
      else if (a.kind === 'check') child = node(1 - player, next, aggressor, number, true, step + 1, follow, lastRaise);
      else child = node(1 - player, next, player, number + 1, false, step + 1, follow, a.to - to[1 - player]);
      self.children.push(child);
    }
    return self;
  }
  const root = node(0, [0, 0], -1, 0, false, 0, true, 0);
  return { root, count };
}

// All holdings that fit the board, with both ranges on the same list.
function holdings(board, ranges, trim) {
  const used = new Set(board), c1 = [], c2 = [], w = [[], []];
  const keep = ranges.map((r) => {
    let sum = 0, n = 0;
    for (let i = 0; i < 1326; i++) { sum += r[i]; n++; }
    return (trim * sum) / n;
  });
  for (let a = 1; a < 52; a++)
    for (let b = 0; b < a; b++) {
      if (used.has(a) || used.has(b)) continue;
      const i = (a * (a - 1)) / 2 + b;
      const x = ranges[0][i] > keep[0] ? ranges[0][i] : 0, y = ranges[1][i] > keep[1] ? ranges[1][i] : 0;
      if (!x && !y) continue;
      c1.push(a); c2.push(b); w[0].push(x); w[1].push(y);
    }
  const scale = w.map((r) => 1 / (r.reduce((s, x) => s + x, 0) || 1));
  return { n: c1.length, c1: Uint8Array.from(c1), c2: Uint8Array.from(c2),
    reach: w.map((r, p) => Float64Array.from(r, (x) => x * scale[p])) };
}
export const pairIndex = (a, b) => (a > b ? (a * (a - 1)) / 2 + b : (b * (b - 1)) / 2 + a);

function order(board, hands, rank) {
  const value = new Int32Array(hands.n), ids = [];
  const used = new Set(board);
  for (let i = 0; i < hands.n; i++) {
    if (used.has(hands.c1[i]) || used.has(hands.c2[i])) continue;
    value[i] = rank([hands.c1[i], hands.c2[i], ...board]);
    ids.push(i);
  }
  ids.sort((a, b) => value[b] - value[a]); // weakest first: a smaller rank is better
  const ends = [];
  for (let i = 0; i < ids.length; i++) if (i + 1 === ids.length || value[ids[i + 1]] !== value[ids[i]]) ends.push(i + 1);
  return { ids: Int32Array.from(ids), ends: Int32Array.from(ends),
    x1: Uint8Array.from(ids, (i) => hands.c1[i]), x2: Uint8Array.from(ids, (i) => hands.c2[i]) };
}

export function solve({ board, pot, stack, ranges, path = [], rank, iterations = 120, budget = 900, seed = 1,
  sizes = [0.33, 0.75, 1.3], raises = [0.9], maxRaises = 3, trim = 0.04, laterSizes = [0.7], rivers = 48, min = 1 }) {
  const isRiver = board.length === 5;
  const hands = holdings(board, ranges, trim), N = hands.n;
  const { c1, c2 } = hands;
  const card = new Float64Array(52);
  let clock = 1;

  const seen = new Float64Array(52);
  function settle(out, opp, ord, P, c, off) {
    // Winning pays the pot and the matched bets, losing costs our bets.
    // `off` is what was already paid on the turn.
    const { ids, ends, x1, x2 } = ord, n = ids.length, half = P / 2, swing = half + c, base = half - off;
    let all = 0, sum = 0;
    card.fill(0);
    seen.fill(0);
    for (let k = 0; k < n; k++) { const r = opp[ids[k]]; if (r) { all += r; card[x1[k]] += r; card[x2[k]] += r; } }
    for (let g = 0, from = 0; g < ends.length; g++) {
      const to = ends[g];
      for (let k = from; k < to; k++) out[ids[k]] = sum - seen[x1[k]] - seen[x2[k]];
      for (let k = from; k < to; k++) { const r = opp[ids[k]]; if (r) { sum += r; seen[x1[k]] += r; seen[x2[k]] += r; } }
      for (let k = from; k < to; k++) {
        const i = ids[k], r = opp[i], a = x1[k], b = x2[k], total = all - card[a] - card[b] + r;
        out[i] = base * total + swing * (out[i] - total + sum - seen[a] - seen[b] + r);
      }
      from = to;
    }
  }
  function folded(out, opp, amount) {
    let all = 0;
    card.fill(0);
    for (let i = 0; i < N; i++) { const r = opp[i]; if (r) { all += r; card[c1[i]] += r; card[c2[i]] += r; } }
    for (let i = 0; i < N; i++) out[i] = amount * (all - card[c1[i]] - card[c2[i]] + opp[i]);
  }
  // Attach storage once. Vectors are reused in every iteration.
  function prepare(node, ord, off = 0) {
    node.value = new Float64Array(N);
    node.ord = ord;
    node.off = off;
    if (node.type === 'act') {
      const A = node.actions.length;
      node.regret = new Float32Array(A * N);
      node.total = new Float32Array(A * N);
      node.sigma = new Float32Array(A * N);
      node.next = node.actions.map(() => new Float64Array(N));
      node.children.forEach((c) => prepare(c, ord, off));
    } else if (node.type === 'deal') {
      node.pass = [new Float64Array(N), new Float64Array(N)];
      node.cards = deck.map((d) => {
        const left = stack - node.to[0];
        const sub = left > 0
          ? buildTree({ pot: pot + 2 * node.to[0], stack: left, sizes: laterSizes, raises: [0.9], maxRaises: 1, river: true, min }).root
          : { type: 'show', to: [0, 0] };
        prepare(sub, orders[d], node.to[0]);
        return { d, sub, pot: pot + 2 * node.to[0] };
      });
    }
  }
  const deck = [], orders = {};
  const fixed = isRiver ? order(board, hands, rank) : null;
  if (!isRiver)
    for (let d = 0; d < 52; d++) if (!board.includes(d)) { deck.push(d); orders[d] = order([...board, d], hands, rank); }
  const { root } = buildTree({ pot, stack, sizes, raises, maxRaises, path, river: isRiver, min });
  prepare(root, fixed);

  function match(node) {
    const A = node.actions.length, { regret, sigma } = node;
    for (let i = 0; i < N; i++) {
      let sum = 0;
      for (let a = 0, k = i; a < A; a++, k += N) if (regret[k] > 0) sum += regret[k];
      for (let a = 0, k = i; a < A; a++, k += N) sigma[k] = sum > MAX ? (regret[k] > 0 ? regret[k] / sum : 0) : 1 / A;
    }
  }
  function average(node) {
    const A = node.actions.length, { total, sigma } = node;
    for (let i = 0; i < N; i++) {
      let sum = 0;
      for (let a = 0, k = i; a < A; a++, k += N) sum += total[k];
      for (let a = 0, k = i; a < A; a++, k += N) sigma[k] = sum > MAX ? total[k] / sum : 1 / A;
    }
  }
  // mode 0 learns, mode 1 plays the average strategy, mode 2 is a best response.
  function walk(node, me, mine, opp, P, mode) {
    const out = node.value;
    if (node.type === 'fold') {
      folded(out, opp, (node.winner === me ? P + node.to[1 - me] : -node.to[me]) - node.off);
    } else if (node.type === 'show') {
      out.fill(0);
      settle(out, opp, node.ord, P, node.to[0], node.off);
    } else if (node.type === 'deal') {
      out.fill(0);
      const list = mode === 0 && rivers < node.cards.length ? sample : node.cards.map((_, i) => i);
      const weight = node.cards.length / list.length / (52 - board.length - 4);
      for (const j of list) {
        const { d, sub, pot: Q } = node.cards[j];
        const [a, b] = node.pass;
        for (let i = 0; i < N; i++) { const hit = c1[i] === d || c2[i] === d; a[i] = hit ? 0 : mine[i]; b[i] = hit ? 0 : opp[i]; }
        const v = walk(sub, me, a, b, Q, mode);
        for (let i = 0; i < N; i++) if (c1[i] !== d && c2[i] !== d) out[i] += weight * v[i];
      }
    } else {
      const A = node.actions.length;
      if (mode) average(node); else match(node);
      const { sigma, regret, total } = node;
      if (node.player === me) {
        for (let a = 0; a < A; a++) {
          const r = node.next[a];
          for (let i = 0, k = a * N; i < N; i++, k++) r[i] = mine[i] * sigma[k];
          walk(node.children[a], me, r, opp, P, mode);
        }
        if (mode === 2) {
          out.fill(-Infinity);
          for (const c of node.children) for (let i = 0; i < N; i++) if (c.value[i] > out[i]) out[i] = c.value[i];
          return out;
        }
        out.fill(0);
        for (let a = 0; a < A; a++) { const v = node.children[a].value; for (let i = 0, k = a * N; i < N; i++, k++) out[i] += sigma[k] * v[i]; }
        if (!mode) {
          const up = clock ** 1.5 / (clock ** 1.5 + 1), share = (clock / (clock + 1)) ** 2;
          for (let a = 0; a < A; a++) {
            const v = node.children[a].value;
            for (let i = 0, k = a * N; i < N; i++, k++) {
              const r = regret[k];
              regret[k] = (r > 0 ? r * up : r * 0.5) + v[i] - out[i];
              total[k] = total[k] * share + mine[i] * sigma[k];
            }
          }
        }
      } else {
        out.fill(0);
        for (let a = 0; a < A; a++) {
          const r = node.next[a];
          for (let i = 0, k = a * N; i < N; i++, k++) r[i] = opp[i] * sigma[k];
          const v = walk(node.children[a], me, mine, r, P, mode);
          for (let i = 0; i < N; i++) out[i] += v[i];
        }
      }
    }
    return out;
  }
  const tmp = new Float64Array(N);
  let sample = [], bag = [], state = seed >>> 0;
  const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
  const begun = Date.now();
  let done = 0;
  for (; done < iterations; done++) {
    clock = done + 1;
    if (!isRiver && rivers < deck.length) {
      // Every river card comes up once before any comes up again.
      sample = [];
      while (sample.length < rivers) {
        if (!bag.length) bag = deck.map((_, i) => i).filter((i) => !sample.includes(i));
        sample.push(bag.splice(Math.floor(random() * bag.length), 1)[0]);
      }
    }
    for (const me of [0, 1]) walk(root, me, hands.reach[me], hands.reach[1 - me], pot, 0);
    if (done > 20 && Date.now() - begun > budget) { done++; break; }
  }
  // Follow the real actions to the decision at hand.
  let node = root;
  const reached = hands.reach.map((r) => r.slice());
  for (const step of path) {
    const a = node.actions.findIndex((x) => x.kind === step.kind &&
      (x.kind !== 'raise' || x.to === Math.min(stack, Math.max(1, Math.round(step.to)))));
    average(node);
    for (let i = 0; i < N; i++) reached[node.player][i] *= node.sigma[a * N + i];
    node = node.children[a];
  }
  const ids = new Int32Array(1326).fill(-1);
  for (let i = 0; i < N; i++) ids[pairIndex(c1[i], c2[i])] = i;
  return {
    iterations: done, hands: N, ms: Date.now() - begun, node, reached, ids,
    // Probability of each action for one holding at this decision.
    strategy(a, b) {
      const i = ids[pairIndex(a, b)];
      if (i < 0 || node.type !== 'act') return null;
      average(node);
      return node.actions.map((x, k) => ({ ...x, p: node.sigma[k * N + i] }));
    },
    // Value of every action at this decision if both sides play on as solved.
    values() {
      const me = node.player;
      walk(root, me, hands.reach[me], hands.reach[1 - me], pot, 1);
      return node.children.map((c) => c.value.slice());
    },
    // Sum of both best-response gains, as a share of the pot.
    exploitability() {
      let gain = 0, joint = 0;
      for (const me of [0, 1]) {
        const v = walk(root, me, hands.reach[me], hands.reach[1 - me], pot, 2).slice();
        for (let i = 0; i < N; i++) gain += hands.reach[me][i] * v[i];
      }
      folded(tmp, hands.reach[1], 1);
      for (let i = 0; i < N; i++) joint += hands.reach[0][i] * tmp[i];
      return (gain / joint - pot) / pot;
    },
  };
}
