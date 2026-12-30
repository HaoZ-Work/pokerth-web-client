// Diagnostic control. No external charts or solver labels are read here.
// This estimates a heads-up push/fold equilibrium only (no other actions).
import { evaluateCardCodes, cardCode } from '../../public/vendor/phe.mjs';
import fs from 'node:fs';
const ranks = 'AKQJT98765432';
const deck = Array.from({ length: 52 }, (_, i) => cardCode(ranks[i % 13], 'dhsc'[Math.floor(i / 13)]));
const n = 169;
const groups = Array.from({ length: n }, () => []);
for (let a = 1; a < 52; a++)
  for (let b = 0; b < a; b++) {
    const lo = Math.min(a % 13, b % 13),
      hi = Math.max(a % 13, b % 13);
    const idx = ((a / 13) | 0) === ((b / 13) | 0) ? lo * 13 + hi : hi * 13 + lo;
    groups[idx].push([a, b]);
  }
let seed = 713598;
function random(m) {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return Math.floor(((seed >>> 0) / 4294967296) * m);
}
const W = new Float64Array(n * n),
  E = new Float64Array(n * n);
const iters = 4000;
for (let i = 0; i < n; i++)
  for (let j = i; j < n; j++) {
    const pairs = [];
    for (const [a, b] of groups[i])
      for (const [c, d] of groups[j]) {
        if (a !== c && a !== d && b !== c && b !== d) pairs.push([a, b, c, d]);
      }
    W[i * n + j] = W[j * n + i] = pairs.length;
    if (i === j) {
      E[i * n + j] = 0.5;
      continue;
    }
    let count = 0;
    const our = new Array(7),
      their = new Array(7),
      used = new Uint16Array(52);
    for (let t = 1; t <= iters; t++) {
      const [a, b, c, d] = pairs[random(pairs.length)];
      used[a] = used[b] = used[c] = used[d] = t;
      our[0] = deck[a];
      our[1] = deck[b];
      their[0] = deck[c];
      their[1] = deck[d];
      for (let k = 2; k < 7; k++) {
        let card = random(52);
        while (used[card] === t) card = random(52);
        used[card] = t;
        our[k] = their[k] = deck[card];
      }
      const u = evaluateCardCodes(our),
        v = evaluateCardCodes(their);
      count += u < v ? 1 : u === v ? 0.5 : 0;
    }
    E[i * n + j] = count / iters;
    E[j * n + i] = 1 - count / iters;
  }
const policy = {};
const gains = {};
for (const depth of [5, 8, 10, 12, 15, 20]) {
  const p = new Float64Array(n).fill(0.5),
    c = new Float64Array(n).fill(0.5);
  for (let t = 2; t <= 2001; t++) {
    const push = new Float64Array(n),
      call = new Float64Array(n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        // Expected chip differential vs folding for each non-overlapping matchup.
        const k = i * n + j,
          showdown = depth * (2 * E[k] - 1);
        push[i] += W[k] * (0.5 + 1 + c[j] * (showdown - 1));
        call[j] += W[k] * p[i] * (1 - showdown);
      }
    if (t === 2001) {
      // Normalize by the number of opposing combinations, conditional on a shove for BB.
      for (const [pos, values] of [
        ['SB', push],
        ['BB', call],
      ]) {
        gains[pos + depth] = Array.from(values, (v, i) => {
          let den = 0;
          for (let j = 0; j < n; j++) den += W[i * n + j] * (pos === 'SB' ? 1 : p[j]);
          return Math.round((v / den) * 1000) / 1000;
        });
      }
    }
    for (let i = 0; i < n; i++) {
      p[i] += (Number(push[i] > 0) - p[i]) / t;
      c[i] += (Number(call[i] > 0) - c[i]) / t;
    }
  }
  for (const [pos, strategy] of [
    ['SB', p],
    ['BB', c],
  ])
    for (let i = 0; i < 13; i++) {
      policy[pos + depth + '_' + ranks[i]] = Array.from(strategy.slice(i * 13, i * 13 + 13), (v) =>
        Number(v >= 0.5),
      ).join('');
    }
}
if (process.argv.includes('--tables')) {
  fs.writeFileSync(
    'public/lab/push-values.mjs',
    '// Generated with node lab/eval/solve.mjs --tables. EV above folding, in BB.\nexport const gains = ' +
      JSON.stringify(gains) +
      ';\n',
  );
} else fs.writeFileSync(process.argv[2] + '/numeric-push.json', JSON.stringify(policy));
