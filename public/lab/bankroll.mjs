import { bankrollError, bankrollRequest, requestKey } from './bankroll-api.mjs';
import { accountPage, displaySaves, playSitting, sittingSave } from './saves.mjs';
import { drain } from './sync.mjs';

const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString('zh-CN');
const pct = (n) => n === null ? '—' : (n * 100).toFixed(1) + '%';
const delta = (n) => (n > 0 ? '+' : '') + fmt(n);
const tone = (n) => n > 0 ? 'gain' : n < 0 ? 'loss' : '';
const date = (d) => new Date(d).toLocaleDateString('zh-CN');
const kind = (s) => s.kind === 'cash' ? '现金桌' : '锦标赛';
const blinds = (s) => s.small_blind + '/' + s.small_blind * 2;
const el = (parent, tag, copy = '') => {
  const node = document.createElement(tag);
  node.textContent = copy;
  parent.append(node);
  return node;
};
const link = (parent, copy, href) => {
  const a = el(parent, 'a', copy);
  a.href = href;
  return a;
};
const heroQuery = new URLSearchParams(location.search).get('hero');
let state;

function curve(container, points, opening) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  const label = '账户净值曲线，起点 ' + fmt(points[0].equity) + '，最新 ' + fmt(points.at(-1).equity);
  svg.setAttribute('viewBox', '0 0 640 120');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('role', 'img');
  const min = points.reduce((v, p) => Math.min(v, p.equity), opening);
  const max = points.reduce((v, p) => Math.max(v, p.equity), opening);
  const x = (i) => 12 + i * 616 / Math.max(1, points.length - 1);
  const y = (v) => max === min ? 60 : 110 - (v - min) * 100 / (max - min);
  const series = points.map((p, i) => [x(i), y(p.equity)]);
  const peaks = points.map((p, i) => [x(i), y(p.equity + p.drawdown)]);
  const shape = (tag, attrs) => {
    const s = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
    svg.append(s);
  };
  shape('path', { d: 'M12 ' + y(opening) + 'H628', stroke: '#b9c9c5', 'stroke-dasharray': '5 6', 'stroke-width': 1.5 });
  shape('polygon', { points: [...series, ...peaks.reverse()].join(' '), fill: '#f6c497' });
  shape('polyline', { points: series.join(' '), fill: 'none', stroke: '#007c69', 'stroke-width': 3 });
  shape('circle', { cx: series.at(-1)[0], cy: series.at(-1)[1], r: 5, fill: '#007c69' });
  container.replaceChildren(svg);
}

function sittingHistory(container, rows) {
  container.replaceChildren();
  if (!rows.length) el(container, 'p', '还没有训练记录。');
  for (const s of rows) {
    const row = s.hands ? link(container, '', '/?' + new URLSearchParams({ sitting: s.id, mode: s.kind })) : el(container, 'div');
    row.className = 'bank-history-row';
    const text = el(row, 'span', kind(s) + ' ' + blinds(s) + ' · ' + s.players + ' 人');
    const reason = { left: '已离桌', forced: s.kind === 'sng' ? '中途退赛' : '强制结束', finished: '第 ' + s.place + ' 名' }[s.close_reason] ?? '进行中';
    el(text, 'small', date(s.opened_at) + ' · ' + reason + ' · ' + s.hands + ' 手');
    el(row, 'b', delta(s.result)).className = tone(s.result);
  }
}
const pairs = (container, rows) => {
  container.replaceChildren();
  for (const [name, value, n = 0] of rows) {
    const row = el(container, 'div');
    el(row, 'dt', name);
    el(row, 'dd', value).className = tone(n);
  }
};

function render() {
  const { hero, account, equity, sitting, sealed } = state;
  $('bank-notice').textContent = '';
  $('bank-open').hidden = !!account;
  $('bank-active').hidden = $('bank-ledger').hidden = !account;
  $('bank-none').hidden = !!account;
  displaySaves((id) => id && id === sitting?.id);
  $('bank-open-form').elements.hero.value = hero ?? '';
  $('bank-sealed').hidden = !sealed.length;
  const reviews = $('bank-reviews');
  reviews.replaceChildren();
  for (const b of sealed) {
    const detail = el(reviews, 'details');
    el(detail, 'summary', date(b.opened_at) + ' 至 ' + date(b.closed_at) + ' · 封存净值 ' + fmt(b.equity));
    el(detail, 'p', b.review).className = 'bank-review';
    sittingHistory(el(detail, 'div'), b.history);
  }
  if (!account) return;
  $('bank-hero').textContent = hero;
  $('bank-equity').textContent = fmt(equity);
  $('bank-change').textContent = '较起始 ' + delta(equity - account.opening);
  $('bank-drawdown').textContent = '回撤 ' + pct(state.drawdownPct);
  pairs($('bank-tiles'), [
    ['净值', fmt(equity)],
    ['较起始', delta(equity - account.opening), equity - account.opening],
    ['当前回撤', pct(state.drawdownPct)],
    ['最大回撤', pct(state.maxDrawdownPct)],
  ]);
  [state.drawdown, state.maxDrawdown].forEach((n, i) => el($('bank-tiles').children[i + 2], 'small', fmt(n)));
  const current = $('bank-current');
  current.hidden = !sitting;
  current.replaceChildren();
  if (sitting) {
    const cash = sitting.kind === 'cash';
    el(current, 'h2', kind(sitting) + '进行中');
    el(current, 'p', blinds(sitting) + ' · ' + sitting.players + ' 人 · 已打 ' + sitting.hands + ' 手');
    const tiles = el(current, 'dl');
    tiles.className = 'tiles';
    pairs(tiles, cash
      ? [['桌上筹码', fmt(sitting.stack)], ['本次盈亏', delta(sitting.result), sitting.result], ['止损线', delta(-sitting.stop_loss)]]
      : [['报名费', fmt(sitting.buy_in)]]);
    const saved = sittingSave(sitting.id);
    if (saved || !(sitting.started_at || sitting.hands)) link(current, '继续打', playSitting(sitting.id)).className = 'go';
    if (!saved) {
      if (sitting.started_at || sitting.hands) el(current, 'p', '此浏览器没有这桌的存档。请用原来的浏览器继续。');
      const force = el(current, 'button', '强制结束');
      force.className = 'plain';
      force.onclick = async () => {
        const consequence = sitting.kind === 'cash'
          ? '结算以已归档的手牌为准。之后补传的手牌仍会计入账户。'
          : '报名费不会退回，也不会发放奖金。';
        if (confirm('确认强制结束这桌？' + consequence)) {
          force.disabled = true;
          try {
            await drain();
            await bankrollRequest('/sittings/' + sitting.id + '/close', { hands: sitting.hands, forced: true });
            await load(hero);
          } catch (e) {
            $('bank-notice').textContent = bankrollError(e);
            force.disabled = false;
          }
        }
      };
    }
  }
  $('bank-plan').hidden = !!sitting || equity < 500;
  $('bank-broke').hidden = !!sitting || equity >= 500;
  plan();
  curve($('bank-curve'), state.curve, account.opening);
  const { discipline: d, after, skill } = state;
  pairs($('bank-discipline'), [
    ['达到止损', d.stops + ' 桌'],
    ['当即离桌', d.leftAtStop + ' 桌'],
    ['止损后又打', d.afterStopHands + ' 手 · ' + delta(d.afterStopNet), d.afterStopNet],
    ['补码', d.rebuys + ' 次 · ' + fmt(d.rebuyAmount)],
    ['买入超过净值 5%', d.overFive + ' 桌'],
    ['单手最大亏损', pct(state.largestLossPct)],
  ]);
  const table = $('bank-after');
  table.replaceChildren();
  const tr = (cells, tag = 'td') => {
    const row = el(table, 'tr');
    cells.forEach((c, i) => el(row, i ? tag : 'th', c));
  };
  const few = (a, v) => a.n < 5 ? '—' : v;
  const columns = [after.loss, after.win];
  const enough = columns.some((a) => a.n >= 5);
  tr(['', '亏一桌后 · ' + after.loss.n, '赢一桌后 · ' + after.win.n], 'th');
  if (enough) {
    tr(['首笔买入', ...columns.map((a) => few(a, pct(a.buyShare)))]);
    tr(['平均小盲', ...columns.map((a) => few(a, a.blind?.toFixed(1)))]);
    tr(['入池', ...columns.map((a) => few(a, pct(a.vpip)))]);
    tr(['翻前加注', ...columns.map((a) => few(a, pct(a.pfr)))]);
  } else el(el(table, 'caption'), 'small', '满 5 桌才比较输赢之后的打法');
  const metrics = $('bank-skill');
  metrics.replaceChildren();
  el(metrics, 'strong', skill.rate === null ? '—' : (skill.rate > 0 ? '+' : '') + skill.rate.toFixed(1)).className = tone(skill.rate);
  el(metrics, 'span', ' BB/100 · ' + skill.hands + ' 手');
  // The interval assumes many hands. One all-in can dominate a short record.
  if (skill.low === null || skill.hands < 200) el(metrics, 'p', '不足 200 手，赢率还说明不了水平。');
  else {
    el(metrics, 'p', '95% 区间 ' + skill.low.toFixed(1) + ' 至 ' + skill.high.toFixed(1) + ' BB/100');
    if (skill.low <= 0 && skill.high >= 0) el(metrics, 'p', '区间包含 0，目前的数据还无法区分正负赢率。');
  }
  sittingHistory($('bank-history'), state.history);
}

const form = $('bank-sitting-form');
let attempt;
// Start from the last table. A new player gets eight seats at 10/20, brings 3,000
// and is reminded at a loss of 500.
let last = {};
try {
  last = JSON.parse(localStorage.getItem('lab.plan.v2')) ?? {};
} catch {}
for (const k of ['kind', 'small_blind', 'stop_loss']) if (last[k]) form.elements[k].value = last[k];
function choices(select, values, selected) {
  select.replaceChildren(...values.map(([value, text]) => new Option(text, value, false, value === selected)));
}
function plan() {
  if (!state?.account) return;
  const f = form.elements;
  const cash = f.kind.value === 'cash';
  for (const row of form.querySelectorAll('.cash-only')) row.hidden = !cash;
  for (const row of form.querySelectorAll('.sng-only')) row.hidden = cash;
  f.stop_loss.disabled = !cash;
  const min = cash ? 2 : 6;
  const players = Math.max(min, Number(f.players.value || last.players) || 8);
  choices(f.players, Array.from({ length: 11 - min }, (_, i) => [i + min, i + min + ' 人']), players);
  const blind = cash ? Number(f.small_blind.value) : 10;
  // Older plans could hold any number of big blinds.
  const depth = Math.min(150, Math.max(50, Math.round((Number(f.buy_in.value || last.buy_in) || 150) / 25) * 25));
  choices(f.buy_in, [50, 75, 100, 125, 150].map((n) => [n, fmt(n * blind * 2) + '（' + n + ' 大盲）']), depth);
  const amount = cash ? depth * blind * 2 : 3000;
  const share = state.equity > 0 ? amount / state.equity : 0;
  const risk = $('bank-risk');
  risk.textContent = amount > state.equity ? '账户净值不足' :
    (cash ? '带入' : '报名费') + '占账户 ' + pct(share) + (share > 0.05 ? '，超过 5%' : '') + (cash ? ' · 到线只提醒一次' : '');
  risk.className = share > 0.05 ? 'loss' : '';
  form.querySelector('button').disabled = amount > state.equity;
  return { kind: f.kind.value, small_blind: blind, players, buy_in: amount,
    stop_loss: cash ? Number(f.stop_loss.value) : null };
}
form.oninput = plan;

async function action(form, fn) {
  const button = form.querySelector('button');
  button.disabled = true;
  $('bank-notice').textContent = '';
  try {
    await fn();
  } catch (e) {
    $('bank-notice').textContent = bankrollError(e);
    button.disabled = false;
  }
}
form.onsubmit = (e) => {
  e.preventDefault();
  const data = { hero: state.hero, ...plan() };
  const fingerprint = JSON.stringify(data);
  if (attempt?.fingerprint !== fingerprint) attempt = { fingerprint, key: requestKey() };
  action(form, async () => {
    const s = await bankrollRequest('/sittings', { ...data, key: attempt.key });
    const saved = {};
    for (const k of ['kind', 'small_blind', 'players', 'buy_in', 'stop_loss']) saved[k] = form.elements[k].value;
    try {
      localStorage.setItem('lab.plan.v2', JSON.stringify(saved));
    } catch {}
    location.href = playSitting(s.id);
  });
};
$('bank-open-form').onsubmit = (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const hero = f.elements.hero.value.trim();
  action(f, async () => {
    await bankrollRequest('', { hero });
    location.replace(accountPage(hero));
  });
};
$('bank-seal-form').onsubmit = (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  action(f, async () => {
    await bankrollRequest('/close', { hero: state.hero, review: f.elements.review.value.trim() });
    f.reset();
    await load(state.hero);
  });
};
async function load(hero = heroQuery) {
  try {
    state = await bankrollRequest(hero ? '?' + new URLSearchParams({ hero }) : '');
    render();
  } catch (e) {
    $('bank-notice').textContent = bankrollError(e);
    displaySaves();
  }
}
// Free games first. Account tables follow once the account is known.
displaySaves((id) => id);
drain().then(() => load());
window.addEventListener('pageshow', (e) => {
  if (e.persisted) load(state?.hero);
});
