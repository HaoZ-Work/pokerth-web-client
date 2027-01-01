import { bestHand } from '../modules/offline/engine.mjs';
import { study } from './study.mjs';
import { cashSettlement } from './cash-settlement.mjs';
function compareHands(a, b) {
  if (!a || !b) return Number(!!b) - Number(!!a);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return b[i] - a[i];
  }
  return 0;
}

// The pot includes returned bets. A player's result is always the stack delta.
export function standings(snap, paid, hero, board = [], heroCards) {
  const rows = Object.entries(snap)
    .filter(([, s]) => s.inHand)
    .map(([id, s]) => {
      const pid = Number(id),
        payout = paid.find((p) => p.pid === pid)?.won || 0;
      const folded = !!s.folded;
      const cards = pid === hero && heroCards ? heroCards : [s.card1, s.card2];
      const hole =
        (!folded || pid === hero) &&
        cards.length === 2 &&
        cards.every((c) => Number.isInteger(c) && c >= 0 && c < 52)
          ? cards
          : null;
      return {
        pid,
        folded,
        hole,
        score: !folded && hole && board.length === 5 ? bestHand([...hole, ...board]) : null,
        net: s.net,
        stack: s.money,
        start: s.money - s.net,
        payout,
        invested: payout - s.net,
        hero: pid === hero,
      };
    });
  for (const p of rows) {
    p.rank = 1 + rows.filter((q) => q.stack > p.stack || (!q.stack && !p.stack && q.start > p.start)).length;
    p.winner = p.payout > 0 && p.net > 0;
  }
  for (const p of rows) {
    const matched = Math.max(0, ...rows.filter((q) => q !== p).map((q) => q.invested));
    p.refund = Math.min(p.payout, Math.max(0, p.invested - matched));
  }
  // Keep the showdown together even when a folded player lost fewer chips.
  // Chip standings remain independent of the order in this hand.
  return rows.sort(
    (a, b) =>
      Number(a.folded) - Number(b.folded) ||
      Number(b.winner) - Number(a.winner) ||
      compareHands(a.score, b.score) ||
      Number(b.hero) - Number(a.hero) ||
      b.net - a.net ||
      a.rank - b.rank,
  );
}
// Expand the evaluator's tie breakers to the five ranks that play.
export function fiveRanks({ r, tb }) {
  const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const [a, b, c, d] = tb;
  const straight = r === 9 ? 12 : a;
  const five =
    r === 1
      ? [a, a, b, c, d]
      : r === 2
        ? [a, a, b, b, c]
        : r === 3
          ? [a, a, a, b, c]
          : r === 6
            ? [a, a, a, b, b]
            : r === 7
              ? [a, a, a, a, b]
              : [4, 8, 9].includes(r)
                ? Array.from({ length: 5 }, (_, i) => (straight - i + 13) % 13)
                : tb;
  return five.map((i) => ranks[i]).join(' ');
}
const fmt = (n) => n.toLocaleString('en-US');
const signed = (n) => (n > 0 ? '+' + fmt(n) : n < 0 ? '−' + fmt(-n) : '0');
const color = (n) => (n > 0 ? 'gain' : n < 0 ? 'loss' : 'even');
function text(parent, tag, cls, label) {
  const item = document.createElement(tag);
  item.className = cls;
  item.textContent = label;
  parent.append(item);
  return item;
}
export function settlement(ov, S, paid, next) {
  clearTimeout(window._winnerTimer);
  const snap = S._handResultSnapshot;
  const cash = window.pokerLab.cash;
  const board = S.commCards.filter(Number.isInteger);
  const rows = standings(snap, paid, S.myId, board, S.myCards);
  const me = rows.find((p) => p.hero);
  const winners = rows.filter((p) => p.winner);
  const total = rows.reduce((s, p) => s + p.payout, 0);
  ov.replaceChildren();
  const panel = text(ov, 'section', 'settle', '');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '手牌结算');
  const top = text(panel, 'div', 'st-top', '');
  const label = text(top, 'div', '', '');
  text(
    label,
    'small',
    '',
    '第 ' + S.handNum + ' 手 · ' + rows.length + ' 人 · 盲注 ' + S.smallBlind + '/' + S.smallBlind * 2,
  );
  text(
    label,
    'h2',
    '',
    me.winner ? '你净赢了这一手' : winners.length > 1 ? '多人分池' : winners.length ? '本手结算' : '本手平分',
  );
  const gain = text(top, 'div', 'st-total ' + color(me.net), '');
  text(gain, 'small', '', '我的净变化');
  text(gain, 'strong', '', signed(me.net));
  const when = window.pokerLab.handTime();
  text(
    panel,
    'div',
    'st-meta',
    new Date(when).toLocaleString('zh-CN', { hour12: false }) + ' 开局 · 总分配 ' + fmt(total),
  );
  if (board.length) {
    const cards = text(panel, 'div', 'st-board', '');
    cards.innerHTML = board.map((c) => window.cardHtml(c, 'sm', true)).join('');
  }
  const lines = text(panel, 'div', 'st-lines', '');
  for (const r of rows) {
    const { hole } = r;
    const visible = !!hole;
    const evaluated = visible && board.length >= 3 ? window.evaluateBestHand(hole, board) : null;
    let hand = evaluated?.label || '';
    if (hand) hand = hand.replace(/^[^0-9a-zA-Z\u4e00-\u9fff]+/u, '');
    if (!hand) hand = visible ? (hole[0] % 13 === hole[1] % 13 ? '口袋对子' : '未成五张') : '未亮牌';
    const row = text(lines, 'div', 'st-person' + (r.winner ? ' won' : '') + (r.hero ? ' hero' : ''), '');
    row.dataset.seat = r.pid;
    const name = text(row, 'div', 'st-ident', '');
    text(name, 'b', '', (r.hero ? '我 · ' : '') + window.getPlayerName(r.pid));
    text(
      name,
      'small',
      '',
      cash ? '结算筹码 ' + fmt(r.stack) :
        (r.stack ? '筹码第 ' + r.rank + ' 名' : '出局 · 第 ' + r.rank + ' 名') + ' · ' + fmt(r.stack),
    );
    if (evaluated) text(name, 'small', 'st-five', fiveRanks(evaluated));
    const middle = text(row, 'div', 'st-cards', '');
    if (visible) middle.innerHTML = hole.map((c) => window.cardHtml(c, 'xsm', false)).join('');
    text(middle, 'small', '', (r.folded ? '弃牌 · ' : '') + hand);
    if (evaluated && !cash) text(middle, 'span', 'st-hand-rank', '牌型 ' + (10 - evaluated.r) + '/10');
    const net = text(row, 'div', 'st-net ' + color(r.net), '');
    text(net, 'b', '', signed(r.net));
    text(
      net,
      'small',
      '',
      r.winner
        ? '赢家 · 净赢'
        : r.refund === r.payout && r.refund > 0
          ? '退回未跟注'
          : r.payout
            ? '分回 ' + fmt(r.payout)
            : '净变化',
    );
    if (!r.folded || r.hero || r.payout > 0)
      text(
        row,
        'div',
        'st-math',
        '分回 ' + fmt(r.payout) + ' − 投入 ' + fmt(r.invested) + ' = ' + signed(r.net),
      );
  }
  const footer = text(panel, 'div', 'st-bottom', '');
  const live = !cash && !window.pokerLab.finalPlace();
  const pause = text(footer, 'button', 'st-save', live ? '退出' : '保存退出');
  pause.onclick = () => (live ? window.pokerLab.quit() : window.pokerLab.pause());
  const cont = text(footer, 'button', 'winner-dismiss', '继续 ▶');
  cont.onclick = () => {
    cont.disabled = true;
    next();
  };
  if (cash) cashSettlement(panel, footer, cont, next, me);
  ov.style.display = 'flex';
}

// A recorder may call an uncalled return a side pot. Recover actual
// contributions and show this ledger only if it reconciles to zero.
export function historyRows(hand, actions, net) {
  const { paid } = study({ hand, actions });
  const snap = {},
    awards = [];
  for (let id = 1; id <= 10; id++) {
    const start = hand['Seat_' + id + '_Cash'];
    if (!(start > 0)) continue;
    const won = actions
      .filter((a) => a.seat === id && ['wins', 'wins (side pot)'].includes(a.action))
      .reduce((n, a) => n + (a.amount || 0), 0);
    awards.push({ pid: id, won });
    const folded = actions.some((a) => a.seat === id && a.action === 'folds');
    const shown = id === 1 || actions.some((a) => a.seat === id && ['shows', 'has'].includes(a.action));
    snap[id] = {
      inHand: true,
      folded,
      net: won - paid[id],
      money: start + won - paid[id],
      card1: shown ? hand['Seat_' + id + '_Card_1'] : null,
      card2: shown ? hand['Seat_' + id + '_Card_2'] : null,
    };
  }
  const rows = standings(snap, awards, 1, hand.board.filter(Number.isInteger));
  if (snap[1]?.net !== net || rows.reduce((n, r) => n + r.net, 0) !== 0) return [];
  return rows;
}
export function rankText(hole, board) {
  if (hole.some((c) => !Number.isInteger(c)) || board.filter(Number.isInteger).length < 3) return '';
  const [category, ...tb] = bestHand([...hole, ...board]);
  const r = category === 8 && tb[0] === 12 ? 9 : category;
  const name = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺', '皇家同花顺'][r];
  return name + ' · ' + fiveRanks({ r, tb });
}
