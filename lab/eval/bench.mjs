// Adapter for the six-max 100 BB public PokerBench split. 1 chip = 0.1 BB.
import fs from 'node:fs';
import { decide } from '../../public/modules/offline/bots.mjs';
import { styles } from '../../public/modules/offline/master.mjs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const pos = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const streets = ['preflop', 'flop', 'turn', 'river'];
const index = (s) => pos.indexOf(s);
const card = (s) => '23456789TJQKA'.indexOf(s[0]) + 13 * 'dhsc'.indexOf(s[1]);
const cards = (s) => (s ? s.match(/../g).map(card) : []);
const units = (s) =>
  s.toLowerCase() === 'allin' ? 1000 : Math.round(10 * parseFloat(s.replace(/^\D+/, '')));
const aggressive = (s) => !['call', 'check', 'fold'].includes(s.toLowerCase());

export function context({ street, hole, board, pre, post, pos: hero, pot, options }) {
  let line = [],
    high = 10,
    min = 10,
    lead = 5,
    cursor = 0,
    dead = 0;
  let ps = pos.map((name, id) => ({
    id,
    committed: id === 4 ? 5 : id === 5 ? 10 : 0,
    street: id === 4 ? 5 : id === 5 ? 10 : 0,
    entered: false,
    opened: false,
    bets: [],
  }));
  const drop = (p) => {
    if (!p.out) {
      dead += p.committed;
      p.out = true;
    }
  };
  const skip = (id) => {
    while (cursor !== id) {
      drop(ps[cursor]);
      cursor = (cursor + 1) % 6;
    }
  };
  function move(id, verb, stage) {
    const p = ps[id];
    const faced = high > p.street;
    let kind = verb.toLowerCase(),
      to = p.street;
    if (kind === 'fold') drop(p);
    else if (kind === 'call') to = high;
    else if (kind !== 'check') {
      to = units(verb);
      min = Math.max(min, to - high);
      high = to;
      lead = id;
      kind = 'bet';
      if (stage) p.bets.push(streets[stage]);
      else p.opened = true;
    }
    const paid = to - p.street;
    line.push({
      id,
      cards: [0, 3, 4, 5][stage],
      kind,
      faced,
      size:
        paid /
        Math.max(
          1,
          ps.reduce((a, b) => a + b.committed, 0),
        ),
      to,
    });
    p.committed += paid;
    p.street = to;
    if (!stage && paid > 0) p.entered = true;
  }
  const toks = pre ? pre.split('/') : [];
  for (let k = 0; k < toks.length; k += 2) {
    const id = index(toks[k]);
    assert(id >= 0);
    skip(id);
    move(id, toks[k + 1], 0);
    cursor = (id + 1) % 6;
  }
  let me = index(hero);
  if (street) {
    for (const p of ps) if (!p.entered) drop(p);
    const order = ps.filter((p) => !p.out).sort((a, b) => ((a.id + 2) % 6) - ((b.id + 2) % 6));
    assert.equal(order.length, 2);
    const seat = (role) => order[role === 'IP' ? 1 : 0].id;
    me = seat(hero);
    let st = 0;
    function next() {
      st++;
      high = 0;
      min = 10;
      for (const p of ps) p.street = 0;
    }
    next();
    const parts = post.split('/');
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === 'dealcards') {
        i++;
        next();
        continue;
      }
      const [role, act, n] = parts[i].split('_');
      move(seat(role), n || act, st);
    }
    assert.equal(st, street);
  } else skip(me);
  const own = ps[me];
  assert(!own.out);
  const opponents = ps.filter((p) => !p.out && p.id !== me).map((p) => ({ ...p, pos: (p.id + 3) % 6, stack: 1000 - p.committed }));
  const stack = 1000 - own.committed,
    callAmt = Math.min(stack, Math.max(0, high - own.street));
  const legal = {
    street: streets[street],
    pot: Math.round(pot * 10),
    bb: 10,
    callAmt,
    canCheck: callAmt === 0,
    canCall: callAmt > 0,
    canFold: callAmt > 0,
    canRaise: options.some(aggressive),
    minRaiseTo: min + high,
    maxRaiseTo: stack + own.street,
  };
  assert(stack > 0 && opponents.length && [...cards(board), ...cards(hole)].every((c) => c >= 0 && c <= 51));
  return {
    gameState: legal.street,
    legal,
    playerId: me,
    hole: cards(hole),
    board: cards(board),
    numPlayers: 6,
    numActive: opponents.length + 1,
    posFromButton: (me + 3) % 6,
    aggressorId: lead,
    stack,
    invested: own.committed,
    stackBB: stack / 10,
    mRatio: stack / 15,
    opponents,
    deadMoney: dead,
    publicLine: line,
    publicStats: Object.fromEntries(
      opponents.map((p) => [p.id, { hands: 0, entered: 0, raises: 0, bets: 0, post: 0, faced: 0, folds: 0 }]),
    ),
  };
}
export function project(d, options) {
  if (d.action === 'raise') {
    const bets = options.filter(aggressive);
    if (bets.length)
      return bets.reduce((a, b) =>
        Math.abs(units(b) - d.amountTo) < Math.abs(units(a) - d.amountTo) ? b : a,
      );
  }
  return (
    options.find((o) => o.toLowerCase() === d.action) ??
    options.find((o) => o.toLowerCase() === 'check') ??
    options.find((o) => o.toLowerCase() === 'fold')
  );
}
export function score(rows, guesses) {
  const tally = rows.map(({ options, label }, i) => {
    const a = guesses[i];
    return [
      Number(options.includes(a)),
      Number(a === label),
      Number(a === label || (!!a && aggressive(a) && aggressive(label))),
      1 / options.length,
    ];
  });
  const summary = (idx) => [
    idx.length,
    ...[0, 1, 2, 3].map((k) => +idx.reduce((s, i) => s + tally[i][k], 0).toFixed(2)),
  ];
  return {
    total: summary(rows.map((_, i) => i)),
    streets: streets.map((_, s) => summary(rows.flatMap((r, i) => (r.street === s ? [i] : [])))),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.argv[2],
    code = process.argv[3];
  const cash = process.argv.includes('--cash');
  const cases = JSON.parse(fs.readFileSync(root + '/cases.json'));
  const ids = JSON.parse(fs.readFileSync(root + '/ids.json'));
  const run = (cashPolicy) => {
    const guesses = [], raw = [];
    for (const { label, ...sample } of cases) {
      let state = (sample.id + 1) * 121;
      const rng = () => {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
      };
      const ctx = context(sample);
      if (cashPolicy) ctx.cash = true;
      const bot =
        code === 'expert' ? { skill: 'expert', aggr: 0.65, rng } : { skill: 'master', arch: code, rng };
      if (code !== 'expert') assert(styles[code]);
      const d = decide(ctx, bot);
      raw.push(d.action);
      guesses.push(project(d, sample.options));
    }
    const data = {
      code,
      full: score(cases, guesses),
      blind: score(
        ids.map((i) => cases[i]),
        ids.map((i) => guesses[i]),
      ),
      raw,
      guesses,
    };
    fs.writeFileSync(root + '/' + code + (cashPolicy ? '-cash' : '') + '.local', JSON.stringify(data));
    console.log(code, cashPolicy ? 'cash' : 'classic', data.full, data.blind);
    return data.full;
  };
  const classic = run(false);
  if (cash) {
    const candidate = run(true);
    console.table(Object.fromEntries(['total', ...streets].map((name, i) => {
      const now = i ? candidate.streets[i - 1] : candidate.total;
      const before = i ? classic.streets[i - 1] : classic.total;
      return [name, { samples: now[0], classic: before[2], cash: now[2], delta: now[2] - before[2] }];
    })));
  }
}
