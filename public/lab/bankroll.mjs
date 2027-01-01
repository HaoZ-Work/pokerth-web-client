import { bankrollError, bankrollRequest, requestKey } from './bankroll-api.mjs';
import { accountPage, playSitting, sittingSave } from './saves.mjs';
import { drain } from './sync.mjs';

const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString('zh-CN');
const pct = (n) => n === null ? '—' : (n * 100).toFixed(1) + '%';
const delta = (n) => (n > 0 ? '+' : '') + fmt(n);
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

function curve(container, points) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  const label = '账户净值曲线，起点 ' + fmt(points[0].equity) + '，最新 ' + fmt(points.at(-1).equity);
  svg.setAttribute('viewBox', '0 0 640 140');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('role', 'img');
  const min = points.reduce((v, p) => Math.min(v, p.equity), Infinity);
  const max = points.reduce((v, p) => Math.max(v, p.equity), -Infinity);
  const x = (i) => 12 + i * 616 / Math.max(1, points.length - 1);
  const y = (v) => max === min ? 70 : 128 - (v - min) * 116 / (max - min);
  const series = points.map((p, i) => [x(i), y(p.equity)]);
  const peaks = points.map((p, i) => [x(i), y(p.equity + p.drawdown)]);
  const shape = (tag, attrs) => {
    const s = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
    svg.append(s);
  };
  shape('polygon', { points: [...series, ...peaks.reverse()].join(' '), fill: '#f6c497' });
  shape('polyline', { points: series.join(' '), fill: 'none', stroke: '#007c69', 'stroke-width': 3 });
  shape('circle', { cx: series.at(-1)[0], cy: series.at(-1)[1], r: 5, fill: '#007c69' });
  container.replaceChildren(svg);
}

function sittingHistory(container, rows) {
  container.replaceChildren();
  if (!rows.length) el(container, 'p', '还没有训练记录。');
  for (const s of rows) {
    const row = el(container, 'div');
    row.className = 'bank-history-row';
    const title = kind(s) + ' · ' + blinds(s) + ' · ' + s.players + ' 人';
    if (s.hands) link(row, title, '/?' + new URLSearchParams({ sitting: s.id, mode: s.kind }));
    else el(row, 'strong', title);
    const reason = { left: '已离桌', forced: s.kind === 'sng' ? '中途退赛' : '强制结束', finished: '第 ' + s.place + ' 名' }[s.close_reason] ?? '进行中';
    el(row, 'p', date(s.opened_at) + ' · ' + reason + ' · ' + s.hands + ' 手 · ' + delta(s.result));
  }
}

function render() {
  const { hero, account, equity, sitting, sealed } = state;
  $('bank-notice').textContent = '';
  $('bank-open').hidden = !!account;
  $('bank-active').hidden = !account;
  $('bank-open-form').elements.hero.value = hero ?? '';
  $('bank-sealed').hidden = !sealed.length;
  const reviews = $('bank-reviews');
  reviews.replaceChildren();
  for (const b of sealed) {
    const detail = el(reviews, 'details');
    el(detail, 'summary', date(b.opened_at) + ' 至 ' + date(b.closed_at) + ' · 封存净值 ' + fmt(b.equity));
    el(detail, 'p', b.review).className = 'bank-review';
    sittingHistory(detail, b.history);
  }
  if (!account) return;
  $('bank-hero').textContent = hero;
  $('bank-equity').textContent = fmt(equity);
  $('bank-change').textContent = '较起始 ' + delta(equity - account.opening);
  $('bank-drawdown').textContent = '当前回撤 ' + fmt(state.drawdown) + '（' + pct(state.drawdownPct) +
    '） · 峰值 ' + fmt(state.peak) + ' · 最大回撤 ' + fmt(state.maxDrawdown) + '（' + pct(state.maxDrawdownPct) + '）';
  const current = $('bank-current');
  current.hidden = !sitting;
  current.replaceChildren();
  if (sitting) {
    el(current, 'h2', '当前牌桌');
    el(current, 'p', kind(sitting) + ' · ' + blinds(sitting) + ' · ' + sitting.players + ' 人 · ' + sitting.hands + ' 手');
    el(current, 'p', '已买入 ' + fmt(sitting.buy_in) + ' · 本次盈亏 ' + delta(sitting.result) +
      (sitting.kind === 'cash' ? ' · 桌上 ' + fmt(sitting.stack) + ' · 止损线 ' + delta(-sitting.stop_loss) : ''));
    link(current, '继续', playSitting(sitting.id)).className = 'go';
    if (!sittingSave(sitting.id)) {
      if (sitting.started_at || sitting.hands) el(current, 'p', '此浏览器没有这桌的存档。请用原来的浏览器继续。');
      const force = el(current, 'button', '强制结束');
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
  plan(true);
  curve($('bank-curve'), state.curve);
  const { discipline: d, after, skill } = state;
  const disc = $('bank-discipline');
  disc.replaceChildren();
  el(disc, 'p', '达到止损 ' + d.stops + ' 桌，其中 ' + d.leftAtStop + ' 桌当即离桌。止损后又打 ' +
    d.afterStopHands + ' 手，净变化 ' + delta(d.afterStopNet) + '。');
  el(disc, 'p', '补码 ' + d.rebuys + ' 次，共 ' + fmt(d.rebuyAmount) + '。单次买入超过净值 5% 的有 ' +
    d.overFive + ' 桌。单手最大亏损占当时净值 ' + pct(state.largestLossPct) + '。');
  const groups = $('bank-after');
  groups.replaceChildren();
  for (const [k, name] of [['loss', '亏损一桌后'], ['win', '盈利一桌后']]) {
    const a = after[k];
    const row = el(groups, 'div');
    el(row, 'strong', name + ' · ' + a.n + ' 桌');
    if (a.n < 5) el(row, 'p', '样本太少');
    else el(row, 'p', '平均首笔买入 ' + pct(a.buyShare) + ' · 平均小盲 ' + a.blind.toFixed(1) +
      ' · 入池 ' + pct(a.vpip) + ' · 翻前加注 ' + pct(a.pfr) + '（' + a.withHands + ' 桌有手牌）');
  }
  const metrics = $('bank-skill');
  metrics.replaceChildren();
  el(metrics, 'p', skill.hands + ' 手' + (skill.rate === null ? '' : ' · ' + skill.rate.toFixed(1) + ' BB/100'));
  // The interval assumes many hands. One all-in can dominate a short record.
  if (skill.low === null || skill.hands < 200) el(metrics, 'p', '不足 200 手，赢率还说明不了水平。');
  else {
    el(metrics, 'p', '95% 区间 ' + skill.low.toFixed(1) + ' 至 ' + skill.high.toFixed(1) + ' BB/100');
    if (skill.low <= 0 && skill.high >= 0) el(metrics, 'p', '区间包含 0，目前的数据还无法区分正负赢率。');
  }
  sittingHistory($('bank-history'), state.history);
}

const form = $('bank-sitting-form');
let attempt, lastDefault;
// Start from the last table. A new player gets eight seats at 10/20 and brings 3,000.
let last = {};
try {
  last = JSON.parse(localStorage.getItem('lab.plan.v2')) ?? {};
} catch {}
for (const k of ['kind', 'small_blind', 'buy_in']) if (last[k]) form.elements[k].value = last[k];
// A hidden field cannot show its own error.
form.addEventListener('invalid', () => { $('bank-more').open = true; }, true);
function plan(resetStop = false) {
  if (!state?.account) return;
  const f = form.elements;
  const cash = f.kind.value === 'cash';
  const min = cash ? 2 : 6;
  if (f.players.options[0]?.value !== String(min)) {
    const old = Number(f.players.value || last.players) || 8;
    f.players.replaceChildren();
    for (let n = min; n <= 10; n++) f.players.add(new Option(String(n), String(n)));
    f.players.value = Math.max(old, min);
  }
  const blind = cash ? Number(f.small_blind.value) : 10;
  const amount = cash ? Number(f.buy_in.value) * blind * 2 : 3000;
  $('bank-buy').hidden = $('bank-stop').hidden = !cash;
  $('bank-entry').hidden = cash;
  $('bank-others').hidden = !cash;
  f.small_blind.disabled = f.stop_loss.disabled = !cash;
  if (!cash) f.small_blind.value = '10';
  $('bank-buy-text').textContent = fmt(amount) + ' 筹码 · ' + f.buy_in.value + ' 大盲';
  if (resetStop && (!f.stop_loss.value || Number(f.stop_loss.value) === lastDefault)) f.stop_loss.value = amount;
  lastDefault = amount;
  $('bank-summary').textContent = f.players.value + ' 人 · 盲注 ' + blind + '/' + blind * 2 + (cash
    ? ' · 带入 ' + fmt(amount) + ' · 亏 ' + fmt(Number(f.stop_loss.value)) + ' 提醒你停'
    : ' 起，每 10 手小涨一级 · 报名费 3,000');
  const share = state.equity > 0 ? amount / state.equity : 0;
  $('bank-risk').textContent = '占账户 ' + pct(share) + (amount > state.equity ? ' · 净值不足' :
    cash ? ' · 止损提醒不会阻止继续训练' : '');
  $('bank-caution').hidden = share <= 0.05;
  form.querySelector('button').disabled = amount > state.equity;
  return { kind: f.kind.value, small_blind: blind, players: Number(f.players.value), buy_in: amount,
    stop_loss: cash ? Number(f.stop_loss.value) : null };
}
form.oninput = (e) => plan(['kind', 'buy_in', 'small_blind'].includes(e.target.name));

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
    const { kind, small_blind, players } = data;
    try {
      localStorage.setItem('lab.plan.v2', JSON.stringify({ kind, small_blind, players, buy_in: form.elements.buy_in.value }));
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
    if (state.hero && !heroQuery) history.replaceState(null, '', accountPage(state.hero));
    render();
  } catch (e) {
    $('bank-notice').textContent = bankrollError(e);
  }
}
drain().then(() => load());
