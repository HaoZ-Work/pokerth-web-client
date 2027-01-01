import { accountPage, getSave, playSitting, saveKey, sittingSave } from './saves.mjs';
import { bankrollRequest } from './bankroll-api.mjs';
import { holdSitting } from './sitting-lock.mjs';
import { openQuit } from './quit.mjs';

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
const params = window.pokerLabPlay ?? new URLSearchParams(location.search);
const resumeId = params.get('resume');
let request = resumeId ? getSave(resumeId) : null;
const sittingId = params.get('sitting') ?? request?.cfg.sitting;
let plan, account;
export const tablePlan = () => plan;
export const accountState = () => account;
export const server = () => current;

// Every way out of a running game asks the same question.
export function quit() {
  const meta = stored?.meta;
  if (!current?.table || !meta || current.stopped) return false;
  // A finished tournament only waits for its result to be read.
  if (meta.place) pause();
  else openQuit({ server: current, meta, plan, pause, discard, mark });
  return true;
}
export function pauseSitting() {
  if (quit()) return true;
  if (!plan) return false;
  location.replace(accountPage(plan.hero));
  return true;
}
function mark() {
  button.textContent = current?.leaving ? '打完就走' : '退出';
}
function discard() {
  if (!current) return;
  paused = true;
  current.stopped = true;
  current._clearHumanTimer();
  window.stopTurnTimer?.();
  finished();
}
const button = document.createElement('button');
button.id = 'lab-pause';
button.type = 'button';
button.textContent = '退出';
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
    mark();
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
  location.replace(plan ? accountPage(plan.hero) : '/');
}
button.onclick = quit;
window.addEventListener('pagehide', () => {
  if (current && !paused && !current.stopped) save();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted && plan) location.reload();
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
  if (!savedUI) {
    // Keep an account game separate from free games created in the same second.
    if (plan) rec._uniqueGameID = 2147483646 - (plan.id - 1) % 1000000000;
    return;
  }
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
  server.masterSeats = s.roster.some((b) => ['pro', 'master'].includes(b.skill))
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
  for (const p of s.roster) if (p.empty) server._vacate(p.id);
  for (const event of log) server._onEngine(event);
  for (const [id, conf] of Object.entries(s.bots)) Object.assign(server.botCfg[id], conf);
  server._roAcc = 0;
  server._newRound = false;
  server.restoredSeconds = s.seconds;
  server._onEngine(s.event);
  server.replaying = false;
  history.replaceState(null, '', plan ? playSitting(plan.id) : '/play?go=train');
}
async function waitFor(test) {
  for (let i = 0; i < 200; i++) {
    if (test()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw Error('resume timeout');
}
export async function beginRestore() {
  if (!resumeId && sittingId === undefined) {
    let saved = false;
    try {
      saved = Object.keys(localStorage).some((k) => k.startsWith('lab.save.v1.'));
    } catch {}
    if (saved) {
      const link = document.createElement('a');
      link.textContent = '有未完成的训练 · 返回手记继续 →';
      link.href = '/';
      link.className = 'lab-back';
      document.getElementById('login-step2')?.prepend(link);
    }
    return;
  }
  const screen = document.createElement('section');
  const message = document.createElement('p');
  const back = document.createElement('a');
  if (sittingId !== undefined) {
    screen.className = 'lab-start-status';
    message.role = 'status';
    message.textContent = '正在读取牌桌…';
    back.href = accountPage();
    back.textContent = '返回账户';
    screen.append(message, back);
    document.body.append(screen);
    if (!Number.isSafeInteger(Number(sittingId)) || Number(sittingId) < 1) {
      message.textContent = '没有找到这桌。';
      return;
    }
  }
  const open = async () => {
    try {
      if (sittingId !== undefined) {
        const id = Number(sittingId);
        account = await bankrollRequest('?sitting=' + id);
        back.href = accountPage(account.hero);
        request = sittingSave(id);
        const s = account.history.find((row) => row.id === id);
        if (!s || (s.closed_at && !(s.close_reason === 'finished' && request?.wait && request.meta.place)))
          throw Error('closed');
        if ((s.started_at || s.hands) && !request) throw Error('no_save');
        plan = { ...s, hero: account.hero };
      }
      const s = request;
      if (!s && !plan) throw Error('no_save');
      await waitFor(() => window.App && window._handlogStore && document.getElementById('nick')?.offsetWidth);
      if (s) {
        const existing = await window._handlogStore.loadAll();
        savedUI = {
          s,
          actions: existing.actions
            .filter((a) => a.sessionId === s.sid && a.actionID <= s.cursor)
            .sort((a, b) => a.actionID - b.actionID),
        };
      }
      const nick = document.getElementById('nick');
      nick.value = plan?.hero ?? s.roster[0].name;
      nick.dispatchEvent(new Event('input', { bubbles: true }));
      window.App.connect();
      await waitFor(() => document.querySelector('.cf-create-btn')?.offsetWidth);
      if (plan && !s) {
        // Check storage before claiming a table that will need a checkpoint.
        localStorage.setItem('lab.storage-check', '1');
        localStorage.removeItem('lab.storage-check');
        const started = await bankrollRequest('/sittings/' + plan.id + '/start', {});
        plan.stack = started.stack;
      }
      if (!plan) document.getElementById('cf-players').value = s.roster.length;
      window.App.createGame();
      await waitFor(() => current?.table);
      if (plan) history.replaceState(null, '', playSitting(plan.id));
      screen.remove();
      return true;
    } catch (e) {
      const detail = {
        no_save: '这台浏览器没有这桌的存档。请用原来的浏览器继续，或回账户页处理。',
        already_started: '这桌已经启动。请用保留存档的浏览器继续。',
        closed: '这桌已经结束。',
        missing: '没有找到这桌。',
      }[e.message] ?? '暂时无法打开牌桌，请检查网络和浏览器存储后重试。';
      if (screen.isConnected) message.textContent = detail;
      else alert(detail);
      return false;
    }
  };
  if (sittingId === undefined) return open();
  try {
    await holdSitting(Number(sittingId), open, () => {
      message.textContent = '这桌已在另一个标签页打开。';
    });
  } catch {
    message.textContent = '暂时无法访问本机存储，请检查浏览器设置后重试。';
  }
}
