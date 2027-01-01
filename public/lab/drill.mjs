import { levels, solve } from './study.mjs';
import { panel } from './shell.mjs';
const $ = (id) => document.getElementById(id);
const ranks = 'AKQJT98765432';
let side,
  depth,
  pick,
  result,
  shown = false,
  done = false,
  played = 0,
  correct = 0;
function cards(i) {
  const row = Math.floor(i / 13),
    col = i % 13;
  return [12 - row, 12 - col + (row >= col ? 13 : 0)];
}
const notation = (i) => {
  const [a, b] = cards(i);
  return (
    ranks[12 - Math.max(a % 13, b % 13)] +
    ranks[12 - Math.min(a % 13, b % 13)] +
    (a % 13 === b % 13 ? '' : b < 13 ? 's' : 'o')
  );
};
for (const n of levels) $('depth').add(new Option(n + ' BB', n));
$('depth').value = '10';
function paint() {
  $('legend').hidden = !shown;
  $('toggle').textContent = shown ? '隐藏范围' : '显示范围';
  $('matrix').replaceChildren();
  for (let i = 0; i < 169; i++) {
    const v = solve(cards(i), side, depth);
    const button = document.createElement('button');
    button.textContent = notation(i);
    if (shown) {
      button.className = v.near ? 'close-ev' : v.ev > 0 ? 'plus-ev' : 'minus-ev';
      button.title = v.action + ' · ' + v.ev + ' BB';
    }
    if (i === pick) button.classList.add('selected');
    button.onclick = () => {
      load(i);
      panel('quiz');
    };
    $('matrix').append(button);
  }
}
function load(i) {
  side = $('side').value;
  depth = Number($('depth').value);
  pick = i;
  done = false;
  result = solve(cards(i), side, depth);
  $('hole').innerHTML = cards(i)
    .map(
      (c) =>
        '<b class="' +
        (c < 13 ? 'black' : 'red') +
        '">' +
        ranks[12 - (c % 13)] +
        '<span>' +
        (c < 13 ? '♠' : '♥') +
        '</span></b>',
    )
    .join('');
  $('question').textContent = side === 'BB' ? '小盲全押，你跟吗？' : '轮到你先行动，要全押吗？';
  $('scene').textContent = '有效筹码 ' + depth + ' BB · ' + notation(i);
  $('score').textContent = '答对 ' + correct + ' / ' + played;
  $('price').textContent =
    side === 'BB'
      ? '已付 1 BB，再跟 ' +
        (depth - 1) +
        ' BB。打平需要 ' +
        (((depth - 1) / (2 * depth)) * 100).toFixed(1) +
        '% 的底池份额。'
      : '已付 0.5 BB，对手可以跟注或弃牌。';
  $('commit').textContent = side === 'BB' ? '跟注' : '全押';
  $('choices').hidden = false;
  $('verdict').textContent = '';
  $('deal').textContent = '换一手 →';
  paint();
}
function answer(yes) {
  if (done) return;
  done = true;
  const ok = result.near || yes === result.ev > 0;
  played++;
  if (ok) correct++;
  $('score').textContent = '答对 ' + correct + ' / ' + played;
  $('choices').hidden = true;
  const ev = result.ev;
  $('verdict').innerHTML =
    '<b class="' +
    (ok ? 'gain' : 'loss') +
    '">' +
    (result.near ? '两种选择接近' : ok ? '判断正确' : '参考动作 · ' + result.action) +
    '</b><p>' +
    $('commit').textContent +
    '相对弃牌的 EV 为 ' +
    (ev > 0 ? '+' : '') +
    ev +
    ' BB。你的选择相对最优动作损失 ' +
    (yes === ev > 0 ? 0 : Math.abs(ev)) +
    ' BB。</p>';
  $('deal').textContent = '下一题 →';
}
$('fold').onclick = () => answer(false);
$('commit').onclick = () => answer(true);
$('toggle').onclick = () => {
  shown = !shown;
  paint();
};
$('deal').onclick = () => load((pick + 1 + Math.floor(Math.random() * 168)) % 169);
$('side').onchange = $('depth').onchange = () => load(pick);
load(Math.floor(Math.random() * 169));
