// Checkpoints never leave this origin. Keep private engine state apart from
// the public hand packet and coach. There is one slot per unfinished game.
const prefix = 'lab.save.v1.';
export const saveKey = (sid, game) => prefix + sid + '.' + game;
export function getSave(id) {
  try {
    const s = JSON.parse(localStorage.getItem(prefix + id));
    return s?.v === 1 && s.sid + '.' + s.game === id && s.cfg && s.roster?.length >= 2 &&
      s.table?.h && s.event && s.meta && Array.isArray(s.log) ? s : null;
  } catch {
    return null;
  }
}
function allSaves() {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(prefix))
      .map((k) => getSave(k.slice(prefix.length))).filter(Boolean);
  } catch {
    return [];
  }
}
export const sittingSave = (id) => allSaves().find((s) => s.cfg.sitting === id);
export const playSitting = (id) => '/play?go=train&sitting=' + id;
export const accountPage = (hero) => '/' + (hero ? '?' + new URLSearchParams({ hero }) : '');
// The running account table has its own card. `skip` says which saves are shown there.
export function displaySaves(skip = () => false) {
  const target = document.getElementById('saves');
  if (!target) return;
  const saves = allSaves().filter((s) => !skip(s.cfg.sitting));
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
    detail.textContent = '未打完 · ' + new Date(s.updated).toLocaleString('zh-CN', { hour12: false });
    copy.append(title, detail);
    const link = document.createElement('a');
    link.className = 'go';
    link.href = s.cfg.sitting ? playSitting(s.cfg.sitting) : '/play?go=train&resume=' + encodeURIComponent(s.sid + '.' + s.game);
    link.textContent = '继续';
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
    row.append(copy, link);
    if (!s.cfg.sitting) row.append(dismiss);
    target.append(row);
  }
}
