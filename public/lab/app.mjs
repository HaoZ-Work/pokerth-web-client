import { historyRows, rankText } from './settlement.mjs';
import { renderTrend } from './trend.mjs';
import { coaching, sessionCoach } from './coach.mjs';
import { accountPage, displaySaves } from './saves.mjs';
import { bankrollRequest } from './bankroll-api.mjs';
displaySaves();
window.addEventListener('pageshow', displaySaves);
import { styles } from '../modules/offline/master.mjs';
import { allInShare, attribution, cause, moves, reasons } from './analysis.mjs';
import { levels } from './levels.mjs';
import { upload, drain } from './sync.mjs';

const $ = (id) => document.getElementById(id);
const esc = (value) => String(value).replace(/[<>&"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const ratio = (a, b) => (b ? ((a / b) * 100).toFixed(1) + '%' : '—');
const money = (n) => (n > 0 ? '+' : '') + Number(n.toFixed(2)) + ' BB';
const date = (d) =>
  new Date(d).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
const key = (r) => r.sid + ' / ' + r.game;
const sum = (list, field) => list.reduce((v, r) => v + Number(r[field]), 0);
const amount = (r) => r.net / r.bb;
const tone = (n) => (n > 0 ? 'gain' : n < 0 ? 'loss' : '');
const card = (i) =>
  Number.isInteger(i) && i >= 0 && i < 52
    ? '<span class="card ' +
      (i < 26 ? 'red' : '') +
      '">' +
      ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'][i % 13] +
      '♦♥♠♣'[Math.floor(i / 13)] +
      '</span>'
    : '';
const hole = (r) => card(r.a) + card(r.b) || '未记录';
const names = {
  easy: '简单',
  normal: '普通',
  hard: '困难',
  pro: levels.pro.name,
  master: levels.master.name + '（原大师）',
  expert: levels.expert.name + '（原专家）',
  mixed: '混合',
  tag: '紧凶',
  lag: '松凶',
  rock: '保守',
  station: '跟注型',
  maniac: '激进',
};
let rows = [],
  filtered = [],
  page = 0;
const perPage = 12;
function notice(t) {
  $('notice').hidden = !t;
  $('notice').textContent = t;
}
function options(id, values) {
  const node = $(id),
    value = node.value;
  node.length = 1;
  for (const [key, label] of values) node.add(new Option(label, key));
  if (values.has(value)) node.value = value;
}
let incoming = new URLSearchParams(location.search);
let sittingFilter;
async function homeBankroll() {
  try {
    const { hero, account, equity, drawdown, drawdownPct, sitting } = await bankrollRequest();
    $('bank-home-link').href = accountPage(hero);
    if (!account) return;
    $('bank-home-equity').textContent = equity.toLocaleString('zh-CN');
    $('bank-home-summary').textContent = '回撤 ' + drawdown.toLocaleString('zh-CN') + '（' +
      (100 * drawdownPct).toFixed(1) + '%） · ' + (sitting
        ? (sitting.kind === 'cash' ? '现金桌' : '锦标赛') + '进行中 · ' + sitting.hands + ' 手'
        : '暂无进行中的牌桌');
  } catch {
    $('bank-home-summary').textContent = '暂时无法读取账户';
  }
}
async function load() {
  try {
    await drain((n) => {
      if (n) notice('仍有未同步的牌局，请保持网络连接后刷新。');
    });
    homeBankroll();
    const result = await fetch('/api/overview');
    if (!result.ok) throw Error();
    rows = await result.json();
    $('status').textContent = '● 已连接';
    options('hero', new Map(rows.map((r) => [r.hero, r.hero])));
    if (incoming?.has('mode')) $('mode').value = incoming.get('mode');
    if (incoming?.has('sitting')) {
      sittingFilter = incoming.get('sitting');
      const match = rows.find((r) => r.sitting_id === sittingFilter);
      if (match) $('hero').value = match.hero;
      incoming = null;
    }
    if (incoming?.has('hand')) {
      const row = rows.find((x) => x.id === incoming.get('hand'));
      incoming = null;
      if (row) {
        $('hero').value = row.hero;
        updateGames();
        $('game').value = key(row);
        render();
        await inspect(row.id);
        return;
      }
      notice('没有找到这手牌，请刷新后再试。');
    }
    if (incoming?.has('session')) {
      const target = incoming.get('session') + ' / ' + incoming.get('game');
      const match = rows.find((r) => key(r) === target);
      if (match) {
        $('hero').value = match.hero;
        updateGames();
        $('game').value = target;
        render();
        incoming = null;
        return;
      }
      notice('暂未找到完整场次，请稍后刷新。');
    }
    updateGames();
  } catch {
    $('status').textContent = '离线';
    notice('暂时无法读取训练记录，请检查连接后刷新。');
  }
}
// The end-to-end verification seat stays accessible without skewing personal results.
const includePlayer = (r) => ($('hero').value ? $('hero').value === r.hero : r.hero !== 'PokerLab-QA');
const includeMode = (r) => (!$('mode').value || $('mode').value === r.mode) &&
  (!sittingFilter || r.sitting_id === sittingFilter);
const includeSkill = (r) => !$('level').value || $('level').value === (r.skill || 'unknown');
function updateGames() {
  const games = new Map();
  for (const r of rows) {
    if (!includePlayer(r) || !includeSkill(r) || !includeMode(r) || ($('origin').value && $('origin').value !== r.source))
      continue;
    const mode = { cash: '现金桌', sng: '锦标赛' }[r.mode];
    if (!games.has(key(r))) games.set(key(r), date(r.at) + ' · ' + r.hero + ' · ' + (mode ?? '第 ' + r.game + ' 场'));
  }
  options('game', new Map([...games].reverse()));
  render();
}
function render() {
  page = 0;
  const n = Number($('size').value);
  filtered = rows.filter(
    (r) =>
      includePlayer(r) &&
      includeSkill(r) &&
      includeMode(r) &&
      (!$('game').value || $('game').value === key(r)) &&
      (!$('origin').value || $('origin').value === r.source) &&
      (!n || (n === 6 ? r.n >= 6 : n === 3 ? r.n >= 3 && r.n <= 5 : r.n === 2)),
  );
  const count = filtered.length;
  $('content').hidden = !count;
  $('empty').hidden = !!count;
  $('empty').querySelector('h2').textContent = rows.some(includePlayer) ? '没有匹配的手牌' : '从第一手开始';
  if (!count) {
    $('list').replaceChildren();
    return;
  }
  renderTrend(filtered);
  const games = new Set(filtered.map(key));
  const results = rows.filter((r) => games.has(key(r)) && r.place);
  sessionCoach($('session-coach'), $('game').value ? results.at(-1) : null);
  // Only rank tournaments that actually started with at least four seats.
  // Never treat a game abandoned before a placing as a top-three finish.
  const starts = new Map(rows.filter((r) => games.has(key(r)) && r.mode !== 'cash' && r.num === 1).map((r) => [key(r), r.n]));
  const ranked = results.filter((r) => starts.get(key(r)) >= 4);
  const possible = [...starts.values()].filter((n) => n >= 4).length;
  $('finishes').hidden = !possible;
  $('finishes').innerHTML =
    '<h2>前三名 · ' +
    ratio(ranked.filter((r) => r.place <= 3).length, ranked.length) +
    '</h2><p>开局至少 4 人，共 ' +
    possible +
    ' 场。已记录名次 ' +
    ranked.length +
    ' 场，进入前三 ' +
    ranked.filter((r) => r.place <= 3).length +
    ' 场，冠军 ' +
    ranked.filter((r) => r.place === 1).length +
    ' 场。</p>';
  const sd = filtered.filter((r) => r.sd);
  const calls = sum(filtered, 'calls'),
    raises = sum(filtered, 'raises');
  const metrics = [
    ['训练手数', count.toLocaleString(), games.size + ' 场 · 已知名次 ' + results.length + ' 场'],
    [
      '自愿入池 · VPIP',
      ratio(sum(filtered, 'vpip'), count),
      '翻前加注 ' + ratio(sum(filtered, 'pfr'), count),
    ],
    [
      '激进系数 · AF',
      calls ? (raises / calls).toFixed(2) : raises ? '∞' : '—',
      raises + ' 次进攻 / ' + calls + ' 次跟注',
    ],
    [
      '净赢手数占比',
      ratio(filtered.filter((r) => r.net > 0).length, count),
      '摊牌 ' + sd.length + ' 手 · 净赢 ' + sd.filter((r) => r.net > 0).length + ' 手',
    ],
  ];
  $('stats').innerHTML = metrics
    .map(
      ([label, val, note]) =>
        '<div class="metric"><small>' + label + '</small><b>' + val + '</b><small>' + note + '</small></div>',
    )
    .join('');
  const last = filtered.slice(-54);
  const max = Math.max(1, ...last.map((r) => Math.abs(amount(r))));
  $('chart').innerHTML = last
    .map((r) => {
      const v = amount(r),
        txt = '第 ' + r.num + ' 手 · ' + money(v);
      return (
        '<button data-id="' +
        r.id +
        '" title="' +
        txt +
        '" aria-label="' +
        txt +
        '"><b style="' +
        (v > 0 ? 'bottom' : 'top') +
        ':50%;height:' +
        Math.max(1, (Math.abs(v) / max) * 48) +
        '%;background:' +
        (v > 0 ? '#08947a' : v < 0 ? '#d66950' : '#aab9b6') +
        '"></b></button>'
      );
    })
    .join('');
  const gain = filtered
    .filter((r) => r.net > 0)
    .map(amount)
    .sort((a, b) => b - a);
  const top = Math.min(gain.length, Math.ceil(count * 0.05));
  const total = (a) => a.reduce((s, v) => s + v, 0);
  $('spread').textContent =
    '最近 ' +
    last.length +
    ' 手，点柱子复盘。' +
    (gain.length
      ? '所选记录中，盈利最高的 ' +
        top +
        ' 手占总盈利的 ' +
        ratio(total(gain.slice(0, top)), total(gain)) +
        '。'
      : '') +
    (results.length
      ? '已知名次的场次中，冠军率 ' +
        ratio(results.filter((r) => r.place === 1).length, results.length) +
        '。'
      : '');
  const byPos = new Map();
  for (const r of filtered) {
    if (!byPos.has(r.pos)) byPos.set(r.pos, []);
    byPos.get(r.pos).push(r);
  }
  $('positions').innerHTML =
    [...byPos]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([p, a]) => {
        const rate = ratio(sum(a, 'vpip'), a.length);
        return (
          '<div class="bar"><strong>' +
          esc(p) +
          '</strong><div><b style="width:' +
          rate +
          '"></b></div><small>' +
          rate +
          '</small><small>' +
          a.length +
          ' 手</small></div>'
        );
      })
      .join('') + '<small>位置按当手在场人数计算。少量样本仅供观察。</small>';
  $('causes').innerHTML = attribution(filtered)
    .map(
      ({ name, n, bb }) =>
        '<div><strong>' +
        name +
        '</strong><span>' +
        n +
        ' 手</span><b class="' +
        tone(bb) +
        '">' +
        money(bb) +
        '</b></div>',
    )
    .join('');
  const groups = [[], [], []];
  const history = new Map();
  for (const r of filtered) {
    const previous = history.get(key(r));
    if (previous && previous.num + 1 === r.num) groups[Math.sign(previous.net) + 1].push(r);
    history.set(key(r), r);
  }
  $('behavior').innerHTML =
    '<div><b>上一手</b><b>样本</b><b>VPIP</b><b>PFR</b></div>' +
    groups
      .map(
        (a, i) =>
          '<div><span>' +
          ['亏损', '持平', '盈利'][i] +
          '</span><span>' +
          a.length +
          '</span><span>' +
          ratio(sum(a, 'vpip'), a.length) +
          '</span><span>' +
          ratio(sum(a, 'pfr'), a.length) +
          '</span></div>',
      )
      .join('');
  showList();
}
function showList() {
  const mode = $('sort').value;
  const list = filtered.filter((r) => (mode === 'sd' ? r.sd : mode === 'allin' ? r.all_in : true)).reverse();
  if (['gains', 'losses'].includes(mode))
    list.sort((a, b) => (amount(a) - amount(b)) * (mode === 'gains' ? -1 : 1));
  $('list').innerHTML =
    list
      .slice(page * perPage, (page + 1) * perPage)
      .map(
        (r) =>
          '<button class="entry" data-id="' +
          r.id +
          '"><span>' +
          hole(r) +
          '</span><span>' +
          esc(r.pos) +
          ' · ' +
          r.n +
          ' 人<small>' +
          date(r.at) +
          ' · #' +
          r.num +
          '</small></span><span class="extra">' +
          esc(r.hero) +
          '<small>' +
          (r.source === 'live' ? '本站训练' : '历史导入') +
          (r.place ? ' · 第 ' + r.place + ' 名' : '') +
          '</small></span><strong class="' +
          tone(r.net) +
          '">' +
          money(amount(r)) +
          '</strong> ›</button>',
      )
      .join('') || '<p>暂无符合条件的手牌。</p>';
  $('prev').disabled = !page;
  $('next').disabled = (page + 1) * perPage >= list.length;
  $('page').textContent = page + 1 + ' / ' + Math.max(1, Math.ceil(list.length / perPage));
}
const labels = {
  'starts as dealer': '庄位',
  'posts small blind': '小盲',
  'posts big blind': '大盲',
  bets: '下注 / 加注至',
  calls: '跟注',
  checks: '过牌',
  folds: '弃牌',
  'is all in with': '全押至',
  has: '亮牌',
  shows: '亮牌',
  wins: '赢池',
  'wins (side pot)': '赢得边池',
  'sits out': '离场',
  'wins game': '获得冠军',
};
async function inspect(id) {
  const r = rows.find((x) => x.id === id);
  $('title').textContent = '第 ' + r.num + ' 手 · ' + money(amount(r));
  $('record').textContent = '加载中…';
  $('detail').showModal();
  try {
    const { players, hand, actions, meta } = await (await fetch('/api/hands/' + id)).json();
    const lines = [
      '<p>' +
        esc(r.hero) +
        ' · ' +
        (meta?.ended ? '' : date(r.at) + ' · ') +
        r.n +
        ' 人 · ' +
        r.pos +
        ' · 大盲 ' +
        r.bb +
        '</p>',
      '<p>' +
        hole(r) +
        '　起始 ' +
        esc(r.stack) +
        ' · 净变化 ' +
        r.net +
        (r.source === 'pdb' ? '（估算）' : '') +
        '</p>',
    ];
    if (meta?.ended) lines.push('<p>开局 ' + date(r.at) + ' · 结算 ' + date(meta.ended) + '</p>');
    if (r.source === 'pdb') lines.push('<p>旧牌谱仅提供会话时间，无法确定逐手时间。</p>');
    if (meta?.skill)
      lines.push(
        '<p>对手难度 · ' +
          esc(names[meta.skill] || meta.skill) +
          '　策略版本 · ' +
          esc(meta.policy || '原版') +
          '</p>',
      );
    if (r.place) lines.push('<p>最终第 ' + r.place + ' 名</p>');
    const ledger = historyRows(hand, actions, r.net);
    if (ledger.length) {
      lines.push('<h3>结算明细 · 分回减投入</h3>');
      for (const row of ledger.filter((p) => !p.folded || p.hero || p.payout > 0)) {
        const who = players.find((p) => p.seat === row.pid)?.player;
        const show = row.hole ? rankText(row.hole, hand.board) : '';
        const returned = row.refund > 0 ? ' · 其中退回未跟注 ' + row.refund : '';
        lines.push(
          '<div class="ledger"><strong>' +
            esc(who) +
            (row.hero ? '（你）' : '') +
            (r.mode === 'cash' ? ' · 筹码 ' + row.stack : ' · 筹码第 ' + row.rank + ' 名') +
            '</strong><b class="' +
            tone(row.net) +
            '">' +
            row.payout +
            ' − ' +
            row.invested +
            ' = ' +
            (row.net > 0 ? '+' : '') +
            row.net +
            '</b><small>' +
            (row.hole ? row.hole.map(card).join('') + ' ' : '') +
            (row.folded ? '弃牌 · ' : '') +
            esc(show || (row.hole ? '未成五张' : '未亮牌')) +
            returned +
            '</small></div>',
        );
      }
    }
    const share = allInShare(hand, actions);
    const reason = cause(r);
    const lastBet = actions.filter((a) => a.seat === 1 && moves.has(a.action)).at(-1);
    let note = '';
    if (reason === '对手弃牌')
      note = lastBet
        ? '对手在' + ['翻牌前', '翻牌', '转牌', '河牌'][lastBet.beRo] + '弃牌，未进入摊牌。'
        : '其他人弃牌，直接获得盲注。';
    if (share)
      note =
        '按双方实际亮牌，' +
        ['翻牌前', '翻牌', '转牌'][share.street] +
        '全押时你的预期底池份额为 ' +
        ratio(share.fraction, 1) +
        '（' +
        (share.street ? '穷举 ' + share.count + ' 种发牌' : '模拟 12,000 次') +
        '，平分计一半）。这是事后对比，不能单独判断决策对错。';
    lines.push(
      '<section class="finding"><strong>' +
        reason +
        '</strong>' +
        (note ? '<p>' + note + '</p>' : '') +
        '</section>',
    );
    let stage = -1,
      botIndex = 0;
    for (const a of actions) {
      if (a.beRo !== stage) {
        stage = a.beRo;
        lines.push(
          '<h3>' +
            ['翻牌前', '翻牌', '转牌', '河牌', '摊牌'][stage] +
            '　' +
            hand.board.slice(0, [0, 3, 4, 5, 5][stage]).map(card).join('') +
            '</h3>',
        );
      }
      const person = players.find((p) => p.seat === a.seat)?.player;
      const botMove = a.seat !== 1 && moves.has(a.action) ? meta?.decisions?.[botIndex++] : null;
      const explanation = botMove?.seat === a.seat ? reasons[botMove.why] : null;
      const show = ['shows', 'has'].includes(a.action)
        ? card(hand['Seat_' + a.seat + '_Card_1']) + card(hand['Seat_' + a.seat + '_Card_2'])
        : '';
      lines.push(
        '<div class="move ' +
          (a.seat === 1 ? 'gain' : '') +
          '"><span>' +
          esc(person) +
          (explanation ? '<small class="intent">' + esc(explanation) + '</small>' : '') +
          (a.seat === 1 ? '（你）' : '') +
          '</span><span>' +
          (a.at
            ? '<small>' + new Date(a.at).toLocaleTimeString('zh-CN', { hour12: false }) + '　</small>'
            : '') +
          (a.ms == null ? '' : '<small>' + Number(a.ms / 1000).toFixed(1) + ' 秒　</small>') +
          esc(
            (a.action === 'wins (side pot)' || a.action === 'wins') &&
              ledger.some((x) => x.pid === a.seat && x.refund > 0 && x.refund === x.payout)
              ? '退回未跟注'
              : labels[a.action] || a.action,
          ) +
          ' ' +
          (a.amount ?? '') +
          show +
          '</span></div>',
      );
    }
    if (meta?.bots)
      lines.push(
        '<h3>机器人配置</h3>' +
          meta.bots
            .map(
              (b) =>
                '<div class="move"><span>' +
                esc(b.name) +
                (b.prior?.hands
                  ? '<small class="intent">此前 ' +
                    Number(b.prior.hands) +
                    ' 手 · 入池 ' +
                    ratio(b.prior.entered, b.prior.hands) +
                    ' · 加注 ' +
                    ratio(b.prior.raises, b.prior.hands) +
                    '</small>'
                  : '') +
                '</span><span>' +
                esc((['pro', 'master'].includes(b.skill) ? styles[b.arch]?.title : names[b.arch]) || '—') +
                ' · ' +
                esc(names[b.skill] || '—') +
                '</span></div>',
            )
            .join(''),
      );
    $('record').innerHTML = lines.join('');
    coaching($('record'), r, { players, hand, actions, meta });
  } catch {
    $('record').textContent = '无法加载这手牌，请重试。';
  }
}

async function ingest(files) {
  let added = 0,
    skipped = 0,
    failed = 0;
  $('import').disabled = true;
  try {
    await import('/modules/handlog.mjs');
    const { _parsePdb } = await import('/modules/journal.mjs');
    const SQL = await window._loadSqlJs();
    for (const file of files) {
      notice('正在解析 ' + file.name);
      let db;
      try {
        db = new SQL.Database(new Uint8Array(await file.arrayBuffer()));
        const { session, sid, games, players, hands, actions } = _parsePdb(db);
        const at = new Date(session.date + 'T' + session.time).toISOString();
        const index = new Map(),
          getKey = (x) => x.uniqueGameID + ':' + x.handID;
        for (const a of actions) {
          const k = getKey(a);
          if (!index.has(k)) index.set(k, []);
          index.get(k).push(a);
        }
        let batch = [];
        async function flush() {
          const n = await upload(batch);
          added += n;
          skipped += batch.length - n;
          batch = [];
        }
        // Older logs can lag one hand at blind changes. The next pre-blind
        // stack provides a better settlement if the game continued.
        const stacks = new Map(hands.map((h) => [getKey(h), h.Seat_1_Cash]));
        for (const hand of hands) {
          const game = games.find((g) => g.uniqueGameID === hand.uniqueGameID);
          const act = index.get(getKey(hand)) || [];
          if (!hand.Seat_1_Cash || !act.some((a) => a.action === 'wins')) {
            skipped++;
            continue;
          }
          batch.push({
            source: 'pdb',
            nextStack: stacks.get(hand.uniqueGameID + ':' + (hand.handID + 1)),
            at,
            sid,
            hand,
            game,
            players: players.filter((p) => p.uniqueGameID === hand.uniqueGameID),
            actions: act,
          });
          if (batch.length === 50) await flush();
        }
        if (batch.length) await flush();
      } catch {
        failed++;
      } finally {
        db?.close();
      }
    }
    notice(
      '新增 ' +
        added +
        ' 手，重复或未完成 ' +
        skipped +
        ' 手。' +
        (failed ? failed + ' 个文件未完整导入，请检查格式与网络后重试。' : ''),
    );
  } catch {
    notice('无法启动导入工具，请刷新后重试。');
  } finally {
    $('import').disabled = false;
    $('file').value = '';
    await load();
  }
}
$('import').onclick = () => $('file').click();
$('file').onchange = (e) => ingest([...e.target.files]);
$('refresh').onclick = () => {
  notice('');
  load();
};
for (const id of ['hero', 'origin', 'level', 'mode']) $(id).onchange = () => {
  sittingFilter = null;
  updateGames();
};
for (const id of ['size', 'game']) $(id).onchange = render;
$('next').onclick = () => {
  page++;
  showList();
};
$('prev').onclick = () => {
  page--;
  showList();
};
$('sort').onchange = () => {
  page = 0;
  showList();
};
$('content').onclick = (e) => {
  const el = e.target.closest('[data-id]');
  if (el) inspect(el.dataset.id);
};
$('close').onclick = () => $('detail').close();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !$('detail').open) load();
});
load();
