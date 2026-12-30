import { rounds, study } from './study.mjs';
const pct = (v) => +v.toFixed(1) + '%';
export function coaching(root, row, packet) {
  const facts = study(packet);
  const { spots, benchmark: b } = facts;
  const section = document.createElement('section');
  section.className = 'coach';
  const heading = document.createElement('h3');
  heading.textContent = '数学复盘';
  section.append(heading);
  const line = (t) => {
    const p = document.createElement('p');
    p.textContent = t;
    section.append(p);
    return p;
  };
  if (b) {
    line('单挑短码 · ' + b.depth + ' BB · ' + b.seat + '　' + (b.approx ? '相邻档插值' : '本地求解器'));
    line(
      '仅允许小盲全押或弃牌时，' +
        (b.near ? '两种选择接近' : '参考动作是' + b.action) +
        '。' +
        (b.seat === 'SB' ? '全押' : '跟注') +
        '相对弃牌的期望差为 ' +
        (b.ev > 0 ? '+' : '') +
        b.ev +
        ' BB。',
    );
    line(
      b.chosen === '其他'
        ? '实战采用了其他尺度，无法用这个模型评分。'
        : '你的动作是' +
            b.chosen +
            '，限定模型下的期望损失为 ' +
            b.loss +
            ' BB。正常牌桌允许其他加注，参考范围可能不同。',
    );
  }
  const prices = spots.filter((p) => p.call > 0);
  if (prices.length) {
    const top = prices.reduce((best, p) => (p.call > best.call ? p : best));
    line(
      rounds[top.stage] +
        '面对本手最大跟注额。可争夺的已有底池 ' +
        top.available +
        '，需补 ' +
        top.call +
        '，直接摊牌时打平需要 ' +
        pct(top.price) +
        ' 的底池份额。',
    );
    line('底池门槛不包含后续下注和对手范围。');
    const info = document.createElement('details');
    info.innerHTML = '<summary>全部跟注门槛 · ' + prices.length + ' 次</summary>';
    for (const p of prices) {
      const item = document.createElement('p');
      item.textContent =
        rounds[p.stage] + '　' + p.call + ' ÷ (' + p.available + ' + ' + p.call + ') = ' + pct(p.price);
      info.append(item);
    }
    section.append(info);
  } else if (!b) line('这手没有需要补筹码的决策。可以复盘你的下注尺度和位置。');
  buttons(section, row, false);
  root.querySelector('.finding').after(section);
}
export function sessionCoach(root, row) {
  root.replaceChildren();
  root.hidden = !row;
  if (row) buttons(root, row, true);
}
function buttons(section, row, session) {
  const area = document.createElement('div');
  area.className = 'coach-body';
  const button = document.createElement('button');
  button.textContent = session ? '请 AI 教练复盘整场' : '请 AI 教练复盘这手';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const key = 'lab.coach.v1.' + (session ? 'session.' : '') + row.sid + '.' + row.game + '.' + row.num;
  function show(data) {
    area.replaceChildren();
    for (const [k, name] of [
      ['spot', '关键决策'],
      ['review', '如何判断'],
      ['practice', '下一次练习'],
    ]) {
      const head = document.createElement('b'),
        body = document.createElement('p');
      head.textContent = name;
      body.textContent = data[k];
      area.append(head, body);
    }
    status.textContent = 'OpenAI · ' + data.model + ' · 训练建议，仅供参考';
    button.hidden = true;
  }
  const label = document.createElement('h3');
  label.textContent = session ? '整场诊断 · 第 ' + row.game + ' 场' : '赛后教练';
  section.append(label, area, button, status);
  status.textContent =
    '点击后使用 OpenAI API（按次计费）。只发送匿名化的' +
    (session ? '本场统计和最多三手的关键决策' : '本手决策和数学结果') +
    '，不发送昵称、时间、存档或对手底牌。';
  try {
    const saved = localStorage.getItem(key);
    if (saved) show(JSON.parse(saved));
  } catch {}
  button.onclick = async () => {
    button.disabled = true;
    status.textContent = '正在分析你的行动顺序和跟注价格…';
    try {
      const response = await fetch('/api/coach/' + (session ? 'session/' : '') + row.id, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!response.ok) throw Error(String(response.status));
      const data = await response.json();
      show(data);
      try {
        localStorage.setItem(key, JSON.stringify(data));
      } catch {}
    } catch (error) {
      status.textContent =
        error.message === '429'
          ? '请求过于频繁，请稍后再试。'
          : '教练暂时不可用，可稍后重试。本地数学结果仍可查看。';
      button.disabled = false;
    }
  };
}
