// Fit the hand orders in public/modules/offline/preflop.mjs to solver answers.
// usage: node lab/eval/fit-preflop.mjs <preflop_60k_train_set_game_scenario_information.csv>
// Each order is a logistic model of "continue or fold" with one offset per
// position. Only the hand weights are used by the game.
import fs from 'node:fs';

const ranks = '23456789TJQKA';
const names = ['high', 'low', 'pair', 'pairRank', 'suited', 'connected', 'ace', 'wheelAce', 'broadway'];
function features(h) {
  const a = ranks.indexOf(h[0]), b = ranks.indexOf(h[2]);
  const hi = Math.max(a, b), lo = Math.min(a, b), pair = a === b, suited = !pair && h[1] === h[3];
  return [pair ? 0 : hi / 12, pair ? 0 : lo / 12, +pair, pair ? hi / 12 : 0, +suited,
    pair ? 0 : Math.max(0, 4 - hi + lo) / 3, +(hi === 12 && !pair), +(suited && hi === 12 && lo <= 3),
    +(!pair && lo >= 8)];
}
// Adam on the hand weights, plain steps on the offsets.
function fit({ x, y, g }) {
  const w = names.map(() => 0), m = names.map(() => 0), v = names.map(() => 0);
  const offset = Object.fromEntries(g.map((k) => [k, 0]));
  const value = (i) => x[i].reduce((s, f, j) => s + f * w[j], offset[g[i]]);
  for (let t = 1; t <= 3000; t++) {
    const grad = w.map((a) => 0.002 * a), shift = {};
    for (let i = 0; i < x.length; i++) {
      const miss = (1 / (1 + Math.exp(-value(i))) - y[i]) / x.length;
      x[i].forEach((f, j) => (grad[j] += miss * f));
      shift[g[i]] = (shift[g[i]] ?? 0) + miss;
    }
    grad.forEach((d, j) => {
      m[j] = 0.9 * m[j] + 0.1 * d;
      v[j] = 0.999 * v[j] + 0.001 * d * d;
      w[j] -= (0.03 * (m[j] / (1 - 0.9 ** t))) / (Math.sqrt(v[j] / (1 - 0.999 ** t)) + 1e-8);
    });
    for (const k in shift) offset[k] -= 2 * shift[k];
  }
  const right = y.filter((a, i) => value(i) > 0 === !!a).length;
  return { weights: w.map((a) => +a.toFixed(2)), match: +(right / y.length).toFixed(3), n: y.length };
}
const sets = Object.fromEntries(['open', 'blind', 'seat', 'three', 'four'].map((k) => [k, { x: [], y: [], g: [] }]));
const add = (k, h, y, g) => { sets[k].x.push(features(h)); sets[k].y.push(y); sets[k].g.push(g); };
const aggressive = (s) => /^\d|allin/i.test(s);
const blind = (p) => p === 'SB' || p === 'BB';
const opened = {};
for (const row of fs.readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/).slice(1)) {
  const found = row.match(/^\d+,([^,]*),(\w+),(\w+),([^,]+),/);
  if (!found) continue;
  const [, line, pos, hole, label] = found;
  const t = line ? line.split('/') : [], raises = [];
  for (let k = 0; k < t.length; k += 2) if (aggressive(t[k + 1])) raises.push([t[k], t[k + 1]]);
  if (t.includes('call')) continue;
  const go = +(label !== 'fold');
  if (!raises.length) {
    if (!blind(pos) && /^\d/.test(label)) (opened[pos] ??= new Set()).add(features(hole).join());
  } else if (raises.at(-1)[1] !== 'allin') {
    if (raises.length === 1) add(blind(pos) ? 'blind' : 'seat', hole, go, pos + raises[0][0]);
    if (raises.length === 2 && raises[0][0] === pos)
      add('three', hole, go, blind(raises[1][0]) && !blind(pos) ? 'IP' : 'OOP');
    if (raises.length === 3 && raises[1][0] === pos) add('four', hole, go, 'all');
  }
}
// The set rarely shows a hand that is not opened, so an unseen class counts as a fold.
for (const pos of Object.keys(opened))
  for (let i = 0; i < 13; i++)
    for (let j = 0; j < 13; j++) {
      const hole = ranks[i] + 'd' + ranks[j] + (i < j ? 'd' : 'h');
      add('open', hole, +opened[pos].has(features(hole).join()), pos);
    }
console.log(names.join(', '));
for (const [k, set] of Object.entries(sets)) console.log(k, JSON.stringify(fit(set)));
