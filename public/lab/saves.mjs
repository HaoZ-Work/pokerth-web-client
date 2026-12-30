// Checkpoints never leave this origin. Keep private engine state apart from
// the public hand packet and coach. There is one slot per unfinished game.
const prefix = 'lab.save.v1.';
export const saveKey = (sid, game) => prefix + sid + '.' + game;
export function getSave(id) {
  try {
    const s = JSON.parse(localStorage.getItem(prefix + id));
    return s?.v === 1 && s.sid + '.' + s.game === id ? s : null;
  } catch {
    return null;
  }
}
export function displaySaves() {
  const target = document.getElementById('saves');
  if (!target) return;
  let saves = [];
  try {
    saves = Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .map((k) => getSave(k.slice(prefix.length)))
      .filter(Boolean);
  } catch {}
  target.hidden = !saves.length;
  target.replaceChildren();
  for (const s of saves.sort((a, b) => b.updated - a.updated)) {
    const row = document.createElement('article');
    const copy = document.createElement('div'),
      title = document.createElement('strong'),
      detail = document.createElement('small');
    title.textContent =
      s.roster[0].name +
      ' · 第 ' +
      s.num +
      ' 手 · ' +
      (s.wait
        ? '等待结算确认'
        : { preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌' }[s.table.h.street] || '进行中');
    detail.textContent = '此浏览器存档 · ' + new Date(s.updated).toLocaleString('zh-CN', { hour12: false });
    copy.append(title, detail);
    const link = document.createElement('a');
    link.className = 'go';
    link.href = '/play?go=train&resume=' + encodeURIComponent(s.sid + '.' + s.game);
    link.textContent = '继续牌局 →';
    const dismiss = document.createElement('button');
    dismiss.className = 'forget-save';
    dismiss.textContent = '×';
    dismiss.setAttribute('aria-label', '放弃此存档');
    dismiss.onclick = () => {
      if (confirm('仅移除此浏览器的未完成存档？已归档的手牌会保留。')) {
        localStorage.removeItem(saveKey(s.sid, s.game));
        displaySaves();
      }
    };
    row.append(copy, link, dismiss);
    target.append(row);
  }
}
