// Post-hand only. Count equity vs the hands actually exposed at showdown.
// Do not use cards dealt after the last decision when building the board.
import { evaluateCardCodes, cardCode } from '../vendor/phe.mjs';
const cards = Array.from({ length: 52 }, (_, i) =>
  cardCode('23456789TJQKA'[i % 13], 'dhsc'[Math.floor(i / 13)]),
);
export const moves = new Set(['folds', 'checks', 'calls', 'bets', 'is all in with']);
export const reasons = {
  short: '短筹码施压',
  defend: '防守入池',
  isolate: '隔离跟注者',
  steal: '后位抢盲',
  open: '主动开池',
  price: '按底池赔率继续',
  discipline: '控制风险',
  commit: '强范围投入',
  reraise: '再加注施压',
  value: '价值下注',
  thin: '薄价值下注',
  draw: '听牌半诈唬',
  bluff: '争取弃牌',
  control: '控制底池',
  solver: '求解器的平衡打法',
};
export function allInShare(hand, actions) {
  const final = actions.filter((a) => moves.has(a.action)).at(-1)?.beRo;
  if (final == null || final >= 3 || !actions.some((a) => a.beRo === final && a.action === 'is all in with'))
    return null;
  const seats = [];
  for (let i = 1; i <= 10; i++)
    if (hand['Seat_' + i + '_Cash'] > 0 && !actions.some((a) => a.seat === i && a.action === 'folds'))
      seats.push(i);
  if (seats.length !== 2 || seats[0] !== 1 || hand.board.filter(Number.isInteger).length !== 5) return null;
  const holes = seats.map((i) => [hand['Seat_' + i + '_Card_1'], hand['Seat_' + i + '_Card_2']]);
  const board = hand.board.slice(0, [0, 3, 4][final]);
  const known = [...holes.flat(), ...board];
  if (known.some((i) => !Number.isInteger(i) || i < 0 || i > 51) || new Set(known).size !== known.length)
    return null;
  const rest = cards.filter((_, i) => !known.includes(i));
  const [ours, theirs] = holes.map((h) => h.map((c) => cards[c]));
  const base = board.map((i) => cards[i]);
  let value = 0,
    count = 0;
  function compare(tail) {
    const a = evaluateCardCodes([...ours, ...base, ...tail]),
      b = evaluateCardCodes([...theirs, ...base, ...tail]);
    count++;
    value += a < b ? 1 : a === b ? 0.5 : 0;
  }
  if (final === 2) for (const card of rest) compare([card]);
  else if (final === 1)
    for (let j = 1; j < rest.length; j++) for (let k = 0; k < j; k++) compare([rest[j], rest[k]]);
  else {
    let seed = 712345;
    for (let i = 0; i < 12000; i++) {
      for (let j = 0; j < 5; j++) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const k = j + Math.floor(((seed >>> 0) / 4294967296) * (rest.length - j));
        [rest[j], rest[k]] = [rest[k], rest[j]];
      }
      compare(rest.slice(0, 5));
    }
  }
  return { fraction: value / count, street: final, count };
}
export function cause(row) {
  if (row.net === 0) return '筹码持平';
  if (row.finish === 'folded' || row.finish === 'uncontested') return row.net > 0 ? '对手弃牌' : '弃牌损失';
  if (row.sd || row.finish === 'showdown') return row.net > 0 ? '摊牌净赢' : '摊牌净亏';
  return row.net > 0 ? '其他净赢' : '其他净亏';
}
export function attribution(rows) {
  const stats = new Map();
  for (const r of rows) {
    const name = cause(r),
      v = stats.get(name) || { name, n: 0, bb: 0 };
    v.n++;
    v.bb += r.net / r.bb;
    stats.set(name, v);
  }
  return [...stats.values()].sort((a, b) => Math.abs(b.bb) - Math.abs(a.bb));
}
