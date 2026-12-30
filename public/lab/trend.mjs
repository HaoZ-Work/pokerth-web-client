// Use browser time and include only hands with an actual hand-start time.
export function periods(rows, byHour) {
  const points = new Map();
  for (const r of rows) {
    if (r.source !== 'live') continue;
    const d = new Date(r.at);
    if (!Number.isFinite(+d)) continue;
    d.setMinutes(0, 0, 0);
    if (!byHour) d.setHours(0);
    const p = points.get(+d) || { date: +d, count: 0, entered: 0, raised: 0 };
    p.count++;
    p.entered += Number(r.vpip);
    p.raised += Number(r.pfr);
    points.set(+d, p);
  }
  return [...points.values()].sort((a, b) => a.date - b.date);
}
export function renderTrend(rows) {
  const el = document.getElementById('timeline');
  const pick = document.getElementById('period');
  const hourly = pick.value === 'hour';
  const data = periods(rows, hourly);
  pick.onchange = () => renderTrend(rows);
  const min = data[0]?.date,
    max = data.at(-1)?.date;
  el.replaceChildren();
  if (!data.length) {
    el.textContent = '仅有会话时间的旧牌谱不参与逐手时间趋势。';
    return;
  }
  const date = (p) =>
    new Date(p.date).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      ...(hourly ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
    });
  const detail = (p) =>
    date(p) +
    ' · ' +
    p.count +
    ' 手 · 入池 ' +
    ((100 * p.entered) / p.count).toFixed(1) +
    '% · 加注 ' +
    ((100 * p.raised) / p.count).toFixed(1) +
    '%';
  const largest = Math.max(...data.map((x) => x.count));
  const X = (p) => (min === max ? 285 : 47 + ((p.date - min) / (max - min)) * 490);
  const Y = (p, key) => 155 - (p[key] / p.count) * 133;
  const bw = Math.min(36, 380 / Math.max(1, (max - min) / (hourly ? 3600000 : 86400000) + 1));
  const stops = [0, 50, 100]
    .map(
      (v) =>
        '<text x="0" y="' +
        (160 - 1.33 * v) +
        '">' +
        v +
        '%</text><path d="M25 ' +
        (155 - 1.33 * v) +
        'H560" stroke="#dce8e7"/>',
    )
    .join('');
  const bars = data
    .map(
      (p) =>
        '<rect x="' +
        (X(p) - bw / 2) +
        '" y="' +
        (155 - (130 * p.count) / largest) +
        '" width="' +
        bw +
        '" height="' +
        (130 * p.count) / largest +
        '" fill="#dcebe8" rx="3"/>',
    )
    .join('');
  const lines = ['entered', 'raised']
    .map((key, i) => {
      const color = i ? '#b65334' : '#087862';
      const coords = data.map((p) => X(p) + ',' + Y(p, key)).join(' ');
      return (
        '<polyline fill="none" stroke="' +
        color +
        '" stroke-width="2.6" points="' +
        coords +
        '"/>' +
        data
          .map(
            (p) =>
              '<circle r="4" cx="' +
              X(p) +
              '" cy="' +
              Y(p, key) +
              '" fill="' +
              color +
              '"><title>' +
              detail(p) +
              '</title></circle>',
          )
          .join('')
      );
    })
    .join('');
  const span = document.createElement('div');
  span.className = 'timespan';
  span.innerHTML =
    '<small>' +
    date(data[0]) +
    '</small><small>' +
    (min === max ? '仅 1 个时段' : date(data.at(-1))) +
    '</small>';
  el.innerHTML =
    '<svg viewBox="0 0 565 170" role="img" aria-label="训练时间、手数、入池和加注率">' +
    stops +
    bars +
    lines +
    '</svg>';
  el.append(span);
  const sel = document.createElement('select');
  sel.setAttribute('aria-label', '查看时段手数');
  for (const p of data.slice().reverse()) sel.add(new Option(date(p) + ' · ' + p.count + ' 手', p.date));
  const label = document.createElement('p');
  sel.onchange = () => {
    label.textContent = detail(data.find((x) => x.date === Number(sel.value)));
  };
  sel.onchange();
  el.append(sel, label);
}
