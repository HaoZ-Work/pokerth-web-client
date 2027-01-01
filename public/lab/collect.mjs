import * as checkpoint from './checkpoint.mjs';
import './roster.mjs';
import { setup } from './setup.mjs';
import { accountPage } from './saves.mjs';
import { drain, upload } from './sync.mjs';

const links = [...document.querySelectorAll('.screen > .header')].map((header) => {
  const a = document.createElement('a');
  a.href = '/#hands';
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
  tablePlan: checkpoint.tablePlan,
  pauseSitting: checkpoint.pauseSitting,
  quit: checkpoint.quit,
  setup,
  closeSitting: checkpoint.finished,
  get cash() { return checkpoint.tablePlan()?.kind === 'cash'; },
  cashContext: () => ({ meta, account: checkpoint.accountState(), server: checkpoint.server() }),
  beforeCashHand(server) {
    if (server.cashNextStack != null) {
      const amount = server.cashNextStack - server._stackOf(server.meId);
      if (amount > 0) server.table.rebuy(amount);
      delete server.cashNextStack;
    }
  },
  // Opponents who left a cash table and the players who took their seats.
  seatChange(changes) {
    const n = (x) => x.toLocaleString('zh-CN');
    window.showToast(changes.map((c) => [
      c.left && c.left + (c.had ? ' 带着 ' + n(c.had) + ' 离桌' : ' 输光离桌'),
      c.joined && c.joined + ' 带 ' + n(c.stack) + ' 坐下',
    ].filter(Boolean).join('，')).join('；'), { icon: '⇄', duration: 6000 });
    document.getElementById('app-toast').classList.add('lab-seat-note');
  },
  handTime: () => meta?.started || Date.now(),
  finalPlace: () => meta?.place,
  pause: checkpoint.pause,
  takeSave: checkpoint.takeSave,
  hydrate: checkpoint.hydrate,
  restoreTable(server, s) {
    meta = s.meta;
    checkpoint.restoreTable(server, s);
  },
  observe(server, ev) {
    if (ev.type === 'handStart') {
      const t = server.table;
      const bots = server.players
        .filter((p) => p.isBot && !p.empty)
        .map(({ id, name, skill, arch }) => {
          const { hands, entered, raises } = t.observations[id];
          return { seat: id, name, skill, arch, prior: { hands, entered, raises } };
        });
      const levels = new Set(bots.map((b) => b.skill));
      const accountMeta = server.cfg.sitting ? { sitting: server.cfg.sitting } : {};
      if (server.cfg.cash) Object.assign(accountMeta, { cash: true, sittingNet: meta?.sittingNet ?? 0,
        stopReached: meta?.stopReached ?? false });
      meta = {
        ...accountMeta,
        started: new Date().toISOString(),
        bots,
        decisions: [],
        policy: levels.has('pro') ? (server.cfg.cash ? 'solver-cash-v1' : 'solver-v1')
          : server.cfg.cash ? 'master-cash-v2' : levels.has('master') ? 'master-v1' : levels.has('expert') ? 'expert-v1' : 'classic',
        startMoney: server.cfg.startMoney,
        raiseEvery: server.cfg.raiseEvery,
        raiseMode: server.cfg.raiseMode,
        blinds: [ev.sb, ev.bb],
        skill: levels.size === 1 ? bots[0].skill : 'mixed',
        engine: window.BUILD_VERSION || '2.1.12-web.46',
        num: ev.handNum,
        stack: server._stackOf(server.meId) + t.h.committed[server.meId],
        people: ev.seats.length,
      };
    }
    if (meta && ['showdown', 'endOfHandHide'].includes(ev.type)) {
      const end = server._stackOf(server.meId);
      meta.finish =
        ev.type === 'endOfHandHide'
          ? 'uncontested'
          : ev.results.some((r) => r.playerId === server.meId)
            ? 'showdown'
            : 'folded';
      meta.net = end - meta.stack;
      meta.ended = new Date().toISOString();
      meta.endStack = end;
      if (server.cfg.cash) {
        meta.sittingNet += meta.net;
        // Remind once, on the hand that reaches the limit.
        meta.stopNow = !meta.stopReached && meta.sittingNet <= -checkpoint.tablePlan().stop_loss;
        meta.stopReached ||= meta.stopNow;
      } else {
        const remaining = server.table.players.filter((p) => p.stack > 0);
        const left = remaining.length;
        meta.winnerId = left === 1 ? remaining[0].id : null;
        const t = server.table;
        const initial = (p) =>
          p.stack + (t.h.committed[p.id] || 0) - (t.h.results?.find((r) => r.playerId === p.id)?.won || 0);
        const above = t.players.filter((p) => p.stack === 0 && initial(p) > meta.stack).length;
        meta.place = !end ? left + above + 1 : left === 1 ? 1 : null;
      }
    }
    checkpoint.recordEvent(server, ev, meta);
  },
  checkArchive(el) {
    checkpoint.finished();
    const back = el.querySelector('.eg-actions');
    const plan = checkpoint.tablePlan();
    if (plan) {
      const link = document.createElement('a');
      link.className = 'archive-status';
      link.href = accountPage(plan.hero);
      link.textContent = '返回训练账户';
      back.before(link);
    }
    const rec = window._handlog;
    const link = document.createElement('a');
    link.className = 'archive-status';
    el.querySelector('.eg-actions').before(link);
    if (!rec?._curGame || localStorage.getItem('pth_stats_track') === '0') {
      link.textContent = '本场未开启手牌记录';
      return;
    }
    const game = rec._curGame.uniqueGameID;
    const player = rec.players.find((p) => p.uniqueGameID === game && p.seat === 1)?.player;
    const total = meta?.num,
      place = meta?.place;
    const counts = new Map();
    for (const a of rec.actions)
      if (a.uniqueGameID === game) counts.set(a.handID, (counts.get(a.handID) || 0) + 1);
    const params = new URLSearchParams({ session: rec.sessionId, game });
    link.href = '/?' + params;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = '正在核对本场记录…';
    const verify = async () => {
      if (!link.isConnected || el.style.display === 'none') return;
      try {
        const response = await fetch('/api/archive?' + params, { signal: AbortSignal.timeout(6000) });
        if (!response.ok) throw Error();
        const saved = await response.json();
        const matched = saved.filter(
          (row) => row.hero === player && counts.get(row.hand_no) === row.events,
        ).length;
        if (matched === total && saved.length === total && saved.at(-1)?.place === place) {
          link.textContent = '已归档 ' + matched + ' / ' + total + ' 手　查看本场 ↗';
          link.dataset.verified = 'true';
          return;
        }
        link.textContent = '已核对 ' + matched + ' / ' + total + ' 手 · 等待同步';
      } catch {
        link.textContent = '暂时无法核对，联网后重试';
      }
      setTimeout(verify, 3000);
    };
    verify();
  },
  note(seat, why) {
    meta?.decisions.push({ seat, why });
  },
  settledWinner() {
    return meta?.winnerId ?? null;
  },
  turn() {
    start = performance.now() - checkpoint.timerStart();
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
    const time = checkpoint.restoreTime(t);
    checkpoint.rememberTime(time);
    return time;
  },
  async capture(rec, hand, actions) {
    if (!meta || meta.sent || !Number.isInteger(meta.net)) return;
    meta.ended = new Date().toISOString();
    const sid = rec.sessionId,
      game = rec._curGame;
    // The log names the players of the first hand. At a cash table they change.
    const players = rec.players.filter((p) => p.uniqueGameID === hand.uniqueGameID)
      .filter((p) => !meta.cash || p.seat === 1 || meta.bots.some((b) => b.seat === p.seat))
      .map((p) => (meta.cash && p.seat > 1 ? { ...p, player: meta.bots.find((b) => b.seat === p.seat).name } : p));
    const packet = { source: 'live', sid, at: meta.started, meta, game, players, hand, actions };
    try {
      localStorage.setItem(
        'lab.pending.' + sid + '.' + hand.uniqueGameID + '.' + hand.handID,
        JSON.stringify(packet),
      );
      meta.sent = true;
      checkpoint.save();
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

checkpoint.beginRestore();
