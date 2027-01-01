import { styles } from '../modules/offline/master.mjs';
import { levels } from './levels.mjs';

const form = document.getElementById('cf-skill-row');
const pills = document.getElementById('cf-skill-pills');
const players = document.getElementById('cf-players');
const panel = document.createElement('section');
panel.id = 'lab-roster';
panel.innerHTML =
  '<label for="lab-lineup">对手风格</label><select id="lab-lineup" aria-label="对手组合"></select><p></p><div id="lab-seats"></div>';
const about = document.createElement('p');
about.id = 'lab-level';
form.append(about, panel);
const select = panel.querySelector('select');
const seats = panel.querySelector('#lab-seats');
const ids = Object.keys(styles);
const fill = (node) => ids.forEach((id) => node.add(new Option(styles[id].title, id)));
select.add(new Option('混合 · 五种风格', 'mix'));
fill(select);
select.add(new Option('逐座设置', 'custom'));
let custom = [];
try {
  const prev = localStorage.getItem('lab.roster');
  if (['mix', 'custom', ...ids].includes(prev)) select.value = prev;
  const list = JSON.parse(localStorage.getItem('lab.seats') || '[]');
  if (Array.isArray(list)) custom = list;
} catch {}
function draw() {
  const n = Math.min(9, Math.max(1, Number(players.value) - 1));
  const level = pills.querySelector('.active')?.dataset.skill;
  about.textContent = levels[level]?.desc ?? '';
  panel.hidden = !['pro', 'master'].includes(level);
  for (const button of pills.querySelectorAll('button'))
    button.setAttribute('aria-pressed', String(button.classList.contains('active')));
  const id = select.value;
  panel.querySelector('p').textContent =
    id === 'mix'
      ? n >= 5
        ? '每五个座位各安排一种风格，顺序随机。'
        : '随机安排不同风格，优先避免重复。'
      : id === 'custom'
        ? '按座位选择风格。对手只看自己的底牌和公开行动。'
        : styles[id].desc + '。';
  seats.replaceChildren();
  if (id !== 'custom') return;
  for (let i = 0; i < n; i++) {
    const label = document.createElement('label');
    label.textContent = '对手 ' + (i + 1);
    const menu = document.createElement('select');
    menu.setAttribute('aria-label', '对手 ' + (i + 1) + ' 的风格');
    fill(menu);
    menu.value = ids.includes(custom[i]) ? custom[i] : ids[i % ids.length];
    custom[i] = menu.value;
    menu.onchange = () => {
      custom[i] = menu.value;
      save();
    };
    label.appendChild(menu);
    seats.appendChild(label);
  }
  save();
}
function save() {
  try {
    localStorage.setItem('lab.roster', select.value);
    localStorage.setItem('lab.seats', JSON.stringify(custom));
  } catch {
    panel.querySelector('p').textContent = '无法保存设置，请允许本地存储。';
  }
}
select.onchange = () => {
  save();
  draw();
};
players.addEventListener('change', draw);
document.addEventListener('click', (e) => {
  if (e.target.closest('.cf-step-btn,.cf-presets-style,.cf-create-reset')) draw();
});
new MutationObserver(draw).observe(pills, { attributes: true, attributeFilter: ['class'], subtree: true });
draw();
