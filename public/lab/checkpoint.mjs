import { getSave, saveKey } from './saves.mjs';

let current,
  log = [],
  before,
  anchor,
  actionTimes = [],
  stored,
  prior,
  gameStart,
  paused = false;
let remaining = 0,
  timerAt = 0,
  elapsedThink = 0;
const copy = (o) => JSON.parse(JSON.stringify(o));
const ui = () => window.PthState;
const replayable = [
  'handStart',
  'blindPosted',
  'actionDone',
  'dealFlop',
  'dealTurn',
  'dealRiver',
  'endOfHandHide',
  'showdown',
];
const resumeId = new URLSearchParams(location.search).get('resume');
let request = resumeId ? getSave(resumeId) : null;
const button = document.createElement('button');
button.id = 'lab-pause';
button.type = 'button';
button.textContent = '暂停';
button.className = 'lab-link';
button.disabled = true;
document
  .querySelector('#s-game .header')
  ?.insertBefore(button, document.querySelector('#s-game .header .header-pills'));

export function recordEvent(server, ev, meta) {
  if (!meta || server.replaying) return;
  if (ev.type === 'handStart') {
    current = server;
    log = [];
    actionTimes = [];
    timerAt = remaining = 0;
    window.pokerLab.reopenedResult = false;
    const rec = window._handlog;
    before = copy(ui()._stats);
    anchor = {
      sid: rec.sessionId,
      game: rec._curGame?.uniqueGameID,
      session: rec.session,
      cursor: rec._actionID,
    };
    gameStart = Object.fromEntries(
      server.table.players.map((p) => [p.id, p.stack + (server.table.h.committed[p.id] || 0)]),
    );
    button.disabled = false;
  }
  if (replayable.includes(ev.type)) {
    // Only the local player's hole cards are needed by the protocol.
    if (ev.type === 'handStart') log.push({ ...ev, holeByPlayer: { 1: ev.holeByPlayer[1] } });
    else log.push(ev);
  }
  if (['turn', 'handComplete', 'gameOver'].includes(ev.type)) {
    stored = { event: ev, meta };
    const human = ev.type === 'turn' && ev.playerId === server.meId;
    remaining = human ? server.cfg.timeout : 0;
    timerAt = 0;
    elapsedThink = 0;
    save();
  }
}
export function timerStart() {
  timerAt = Date.now();
  return elapsedThink;
}
export function restoreTime(slot) {
  if (prior?.length) return prior.shift();
  return slot;
}
export function rememberTime(time) {
  actionTimes.push(time);
}
export function save() {
  if (!current?.table || !stored || !anchor?.game || paused || current.stopped) return false;
  const t = current.table,
    h = t.h;
  const { event, meta } = stored;
  const seconds = remaining
    ? Math.max(1, remaining - (timerAt ? Math.floor((Date.now() - timerAt) / 1000) : 0))
    : null;
  const snap = {
    v: 1,
    ...anchor,
    updated: Date.now(),
    roster: current.players,
    cfg: current.cfg,
    bots: current.botCfg,
    seconds,
    think: elapsedThink + (timerAt ? Date.now() - timerAt : 0),
    gameStart,
    before,
    actionTimes,
    log,
    event,
    meta,
    wait: event.type !== 'turn',
    num: t.handNum,
    table: {
      players: t.players,
      observations: t.observations,
      level: t.level,
      sb: t.sb,
      bb: t.bb,
      button: t.button,
      elapsed: t.now() - t.t0,
      h: {
        ...h,
        sbP: h.sbP.id,
        bbP: h.bbP.id,
        _order: h._order.map((p) => p.id),
        needsToAct: [...h.needsToAct],
        noReraise: [...h.noReraise],
      },
    },
  };
  try {
    localStorage.setItem(saveKey(anchor.sid, anchor.game), JSON.stringify(snap));
    return true;
  } catch {
    return false;
  }
}
export function pause() {
  if (!save()) {
    alert('无法写入本机存档，请检查浏览器存储空间。');
    return;
  }
  paused = true;
  current.stopped = true;
  current._clearHumanTimer();
  window.stopTurnTimer?.();
  location.replace('/');
}
button.onclick = pause;
window.addEventListener('pagehide', () => {
  if (current && !paused && !current.stopped) save();
});
export function finished() {
  try {
    if (anchor?.game) localStorage.removeItem(saveKey(anchor.sid, anchor.game));
  } catch {}
  stored = current = null;
  button.disabled = true;
}
export function takeSave() {
  const data = request;
  request = null;
  return data;
}
let savedUI;
export function hydrate(state, rec) {
  if (!savedUI) return;
  const { s, actions } = savedUI;
  savedUI = null;
  state.handNum = s.num - 1;
  Object.assign(state._stats, s.before);
  state._statsInited = !!state._stats.startMoney;
  state.gameStartMoney = s.cfg.startMoney;
  for (const id of state.seats) {
    state.seatData[id].money = s.gameStart[id] ?? 0;
    state.seatData[id].active = state.seatData[id].money > 0;
  }
  rec.sessionId = s.sid;
  rec.session = s.session;
  rec._uniqueGameID = s.game - 1;
  rec._actionID = s.cursor;
  rec.actions = actions;
}
export function restoreTable(server, s) {
  current = server;
  const t = server.table;
  Object.assign(t, s.table, { handNum: s.num, t0: t.now() - s.table.elapsed });
  const byId = (id) => t.players.find((p) => p.id === id);
  const h = t.h;
  h._order = h._order.map(byId);
  h.sbP = byId(h.sbP);
  h.bbP = byId(h.bbP);
  h.needsToAct = new Set(h.needsToAct);
  h.noReraise = new Set(h.noReraise);
  server._meBusted = byId(server.meId).stack === 0 && !byId(server.meId).in;
  server.masterSeats = s.roster.some((b) => b.skill === 'master')
    ? s.roster.slice(1).map((b) => b.arch)
    : null;
  before = s.before;
  gameStart = s.gameStart;
  anchor = { sid: s.sid, game: s.game, session: s.session, cursor: s.cursor };
  log = s.log;
  actionTimes = [];
  prior = s.actionTimes.slice();
  if (!s.wait && s.event.isBot)
    s.meta.decisions = s.meta.decisions.slice(
      0,
      log.filter((a) => a.type === 'actionDone' && a.playerId !== server.meId).length,
    );
  stored = { event: s.event, meta: s.meta };
  remaining = s.seconds;
  timerAt = 0;
  elapsedThink = s.think || 0;
  window.pokerLab.seconds = s.seconds;
  window.pokerLab.reopenedResult = s.wait && !!s.meta.sent;
  button.disabled = false;
  // Replay only public messages of this hand. Do not execute past bets again.
  server.replaying = true;
  for (const event of log) server._onEngine(event);
  for (const [id, conf] of Object.entries(s.bots)) Object.assign(server.botCfg[id], conf);
  server._roAcc = 0;
  server._newRound = false;
  server.restoredSeconds = s.seconds;
  server._onEngine(s.event);
  server.replaying = false;
  history.replaceState(null, '', '/play?go=train');
}
async function waitFor(test) {
  for (let i = 0; i < 200; i++) {
    if (test()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw Error('resume timeout');
}
export async function beginRestore() {
  if (!resumeId) {
    let paused = false;
    try {
      paused = Object.keys(localStorage).some((k) => k.startsWith('lab.save.v1.'));
    } catch {}
    if (paused) {
      const link = document.createElement('a');
      link.textContent = '有未完成的训练 · 返回手记继续 →';
      link.href = '/';
      link.className = 'lab-back';
      document.getElementById('login-step2')?.prepend(link);
    }
    return;
  }
  if (!request) {
    alert('此设备没有找到该存档。');
    return;
  }
  try {
    await waitFor(() => window.App && window._handlogStore && document.getElementById('nick')?.offsetWidth);
    const s = request;
    const existing = await window._handlogStore.loadAll();
    savedUI = {
      s,
      actions: existing.actions
        .filter((a) => a.sessionId === s.sid && a.actionID <= s.cursor)
        .sort((a, b) => a.actionID - b.actionID),
    };
    const nick = document.getElementById('nick');
    nick.value = s.roster[0].name;
    nick.dispatchEvent(new Event('input', { bubbles: true }));
    window.App.connect();
    await waitFor(() => document.querySelector('.cf-create-btn')?.offsetWidth);
    document.getElementById('cf-players').value = s.roster.length;
    window.App.createGame();
    await waitFor(() => current?.table);
  } catch {
    alert('本次恢复未完成，存档仍在。请返回首页重试。');
  }
}
