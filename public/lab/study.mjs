import { gains } from './push-values.mjs';
import { moves } from './analysis.mjs';

export const levels = [5, 8, 10, 12, 15, 20];
export const rounds = ['翻牌前', '翻牌', '转牌', '河牌'];
export const notation = (i) => '23456789TJQKA'[i % 13] + 'dhsc'[Math.floor(i / 13)];
export function solve(hole, seat, depth) {
  if (
    !['BB', 'SB'].includes(seat) ||
    !Number.isFinite(depth) ||
    depth < 5 ||
    depth > 20 ||
    hole.length !== 2 ||
    hole[0] === hole[1] ||
    hole.some((c) => !Number.isInteger(c) || c < 0 || c > 51)
  )
    return null;
  const [a, b] = hole.map((n) => 12 - (n % 13));
  const suited = Math.floor(hole[0] / 13) === Math.floor(hole[1] / 13);
  const lo = Math.min(a, b),
    hi = Math.max(a, b);
  const index = suited ? lo * 13 + hi : hi * 13 + lo;
  const high = levels.find((x) => x >= depth),
    low = levels.filter((x) => x <= depth).at(-1);
  const t = high === low ? 0 : (depth - low) / (high - low);
  const ev = gains[seat + low][index] * (1 - t) + gains[seat + high][index] * t;
  return {
    seat,
    depth: +depth.toFixed(2),
    approx: high !== low,
    ev: +ev.toFixed(3),
    action: ev >= 0 ? (seat === 'SB' ? '全押' : '跟注') : '弃牌',
    near: Math.abs(ev) < 0.08,
  };
}

// Rebuild the pot from the recorder's call deltas and raise-to totals.
// Uncalled excess above the hero's stack cannot be won by calling.
export function study({ hand: h, actions }) {
  const bb = h.bbAmount,
    hole = [h.Seat_1_Card_1, h.Seat_1_Card_2];
  const seats = Array.from({ length: 10 }, (_, i) => i + 1).filter((id) => h['Seat_' + id + '_Cash'] > 0);
  const stack = (id) => h['Seat_' + id + '_Cash'] || 0;
  let stage = -1,
    highest = 0,
    street = {},
    previous = 0;
  const paid = Array(11).fill(0),
    out = new Set(),
    spots = [];
  const valid = hole.every((i) => Number.isInteger(i) && i >= 0 && i < 52);
  let benchmark = null;
  for (const a of actions) {
    const { seat, action, amount } = a;
    const blind = action.startsWith('posts ');
    if (!blind && !moves.has(action)) continue;
    if (stage !== a.beRo) {
      stage = a.beRo;
      street = {};
      highest = 0;
    }
    const own = street[seat] || 0;
    const call = Math.min(stack(seat) - paid[seat], Math.max(0, highest - own));
    const active = seats.filter((id) => !out.has(id));
    const pot = paid.reduce((s, n) => s + n, 0);
    if (seat === 1 && !blind) {
      const available = paid.reduce((s, n) => s + Math.min(n, paid[1] + call), 0);
      if (seats.length === 2 && stage === 0 && valid) {
        const villain = seats.find((s) => s !== 1);
        const first = previous === 0 && seat === h.sbSeat;
        const facing =
          previous === 1 &&
          seat === h.bbSeat &&
          call > 0 &&
          (paid[villain] === stack(villain) || paid[villain] >= stack(1));
        if (first || facing) {
          const ref = solve(hole, first ? 'SB' : 'BB', Math.min(stack(1), stack(villain)) / bb);
          if (ref) {
            const shove = amount >= Math.min(stack(1), stack(villain));
            const chosen = action === 'folds' ? '弃牌' : facing ? '跟注' : shove ? '全押' : '其他';
            benchmark = {
              ...ref,
              chosen,
              loss: chosen === '其他' ? null : chosen === ref.action ? 0 : Math.abs(ref.ev),
            };
          }
        }
      }
      spots.push({
        stage,
        action,
        amount,
        call,
        pot,
        available,
        active: active.length,
        stack: stack(1) - paid[1],
        price: call ? +((100 * call) / (available + call)).toFixed(2) : null,
        board: h.board.slice(0, [0, 3, 4, 5][stage]).filter(Number.isInteger).map(notation),
      });
    }
    const add =
      blind || action === 'calls'
        ? amount
        : action === 'bets' || action === 'is all in with'
          ? amount - own
          : 0;
    const delta = Math.min(stack(seat) - paid[seat], Math.max(0, add || 0));
    paid[seat] += delta;
    street[seat] = own + delta;
    highest = Math.max(highest, street[seat]);
    if (action === 'folds') out.add(seat);
    if (!blind) previous++;
  }
  return { paid, spots, benchmark, bb, hole: valid ? hole.map(notation) : [] };
}
