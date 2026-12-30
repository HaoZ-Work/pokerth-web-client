// The pot includes returned bets. A player's result is always the stack delta.
export function standings(snap, paid, hero) {
  const rows = Object.entries(snap)
    .filter(([, s]) => s.inHand)
    .map(([id, s]) => {
      const pid = Number(id),
        payout = paid.find((p) => p.pid === pid)?.won || 0;
      return {
        pid,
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
  return rows.sort(
    (a, b) =>
      Number(b.winner) - Number(a.winner) ||
      Number(b.hero) - Number(a.hero) ||
      b.net - a.net ||
      a.rank - b.rank,
  );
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
  const rows = standings(snap, paid, S.myId);
  const me = rows.find((p) => p.hero);
  const winners = rows.filter((p) => p.winner);
  const board = S.commCards.filter(Number.isInteger);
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
    const s = snap[r.pid];
    const hole = r.hero ? S.myCards : [s.card1, s.card2];
    const visible = hole.every(Number.isInteger);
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
      (r.stack ? '筹码第 ' + r.rank + ' 名' : '出局 · 第 ' + r.rank + ' 名') + ' · ' + fmt(r.stack),
    );
    const middle = text(row, 'div', 'st-cards', '');
    if (visible) middle.innerHTML = hole.map((c) => window.cardHtml(c, 'xsm', false)).join('');
    text(middle, 'small', '', (s.folded ? '弃牌 · ' : '') + hand);
    if (evaluated && (r.hero || r.winner))
      text(middle, 'span', 'st-hand-rank', '牌型 ' + (10 - evaluated.r) + '/10');
    const net = text(row, 'div', 'st-net ' + color(r.net), '');
    text(net, 'b', '', signed(r.net));
    text(net, 'small', '', r.winner ? '赢家 · 净赢' : r.payout ? '分回 ' + fmt(r.payout) : '净变化');
    if (r.winner || r.hero || r.payout > 0)
      text(
        row,
        'div',
        'st-math',
        '分回 ' + fmt(r.payout) + ' − 投入 ' + fmt(r.invested) + ' = ' + signed(r.net),
      );
  }
  const footer = text(panel, 'div', 'st-bottom', '');
  const pause = text(footer, 'button', 'st-save', '保存退出');
  pause.onclick = () => window.pokerLab.pause();
  const cont = text(footer, 'button', 'winner-dismiss', '继续 ▶');
  cont.onclick = () => {
    cont.disabled = true;
    next();
  };
  ov.style.display = 'flex';
}
