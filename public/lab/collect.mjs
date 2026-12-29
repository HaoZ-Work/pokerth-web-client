import { drain, upload } from './sync.mjs';

const links = [...document.querySelectorAll('.screen > .header')].map((header) => {
  const a = document.createElement('a');
  a.href = '/';
  a.target = '_blank';
  a.rel = 'noopener';
  a.className = 'lab-link';
  a.textContent = '复盘';
  header.insertBefore(a, header.querySelector('.header-pills') || null);
  return a;
});
let meta,
  start,
  warning = false;
function status(n) {
  for (const a of links) {
    const off = localStorage.getItem('pth_stats_track') === '0';
    a.textContent = off ? '记录已停' : warning || n < 0 ? '同步异常' : n ? n + ' 待传' : '复盘 ↗';
    a.toggleAttribute('data-warn', off || warning || n !== 0);
  }
}
window.pokerLab = {
  observe(server, ev) {
    if (ev.type === 'handStart') {
      const t = server.table;
      const bots = server.players
        .filter((p) => p.isBot)
        .map(({ name, skill, arch }) => ({ name, skill, arch }));
      const levels = new Set(bots.map((b) => b.skill));
      meta = {
        started: new Date().toISOString(),
        bots,
        skill: levels.size === 1 ? bots[0].skill : 'mixed',
        engine: window.BUILD_VERSION || '2.1.12-web.46',
        num: ev.handNum,
        stack: server._stackOf(server.meId) + t.h.committed[server.meId],
        people: ev.seats.length,
      };
    }
    if (meta && ['showdown', 'endOfHandHide'].includes(ev.type)) {
      const end = server._stackOf(server.meId);
      meta.net = end - meta.stack;
      const left = server.table.players.filter((p) => p.stack > 0).length;
      meta.place = !end ? left + 1 : left === 1 ? 1 : null;
    }
  },
  turn() {
    start = performance.now();
  },
  timing(seat, action) {
    const t = { at: new Date().toISOString() };
    if (
      seat === 1 &&
      start != null &&
      ['calls', 'checks', 'folds', 'bets', 'is all in with'].includes(action)
    ) {
      t.ms = Math.round(performance.now() - start);
      start = null;
    }
    return t;
  },
  async capture(rec, hand, actions) {
    if (!meta || meta.sent || !Number.isInteger(meta.net)) return;
    const sid = rec.sessionId,
      game = rec._curGame;
    const players = rec.players.filter((p) => p.uniqueGameID === hand.uniqueGameID);
    const packet = { source: 'live', sid, at: meta.started, meta, game, players, hand, actions };
    try {
      localStorage.setItem(
        'lab.pending.' + sid + '.' + hand.uniqueGameID + '.' + hand.handID,
        JSON.stringify(packet),
      );
      meta.sent = true;
      await drain(status);
    } catch {
      try {
        await upload([packet]);
      } catch {
        warning = true;
        status(-1);
      }
    }
  },
};
drain(status);
setInterval(() => drain(status), 10000);
window.addEventListener('online', () => drain(status));
