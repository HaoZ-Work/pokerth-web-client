// Free practice starts with one fixed, sensible setup. Everything else is
// behind 更多设置, and that choice is remembered.
import { tourney } from '../modules/offline/tourney.mjs';

const $ = (id) => document.getElementById(id);
const form = $('create-form');
const intro = document.createElement('p');
intro.id = 'lab-setup';
const toggle = document.createElement('button');
toggle.type = 'button';
toggle.id = 'lab-more';
form.prepend(intro);
form.querySelector('.cf-actions').before(toggle);
const put = (id, v) => {
  $(id).value = v;
  $(id).dispatchEvent(new Event('input'));
};
let custom = false;
try {
  custom = localStorage.getItem('lab.setup') === 'custom';
} catch {}

function standard() {
  put('cf-stack', tourney.stack);
  put('cf-blind', tourney.smallBlind);
  put('cf-raise-every', tourney.raiseEvery);
  $('cf-rm1').checked = true;
  window.App.setRaiseMode(1);
  put('cf-manual-blinds', tourney.manualBlinds.join(','));
  window.App.setManualBlindsMode(true);
  window.App.setAfterMB(1);
  window.App.setBotSkill('pro');
}
function draw() {
  form.classList.toggle('lab-simple', !custom);
  toggle.textContent = custom ? '用标准设置' : '更多设置';
  intro.textContent = '标准训练：对手用主力训练级别，每人 ' + tourney.stack.toLocaleString('en-US') + ' 筹码，盲注 ' +
    tourney.smallBlind + '/' + 2 * tourney.smallBlind + ' 起，每 ' + tourney.raiseEvery + ' 手小涨一级，每次行动 ' +
    $('cf-timeout').value + ' 秒。';
}
// The form has just been filled for a new game.
export function setup() {
  // The preset replaces the last values, so bring them back.
  if (custom) window.App._applyCreateFormDefaults(true);
  else standard();
  draw();
}
toggle.onclick = () => {
  custom = !custom;
  try {
    localStorage.setItem('lab.setup', custom ? 'custom' : 'standard');
  } catch {}
  if (!custom) standard();
  draw();
};
draw();
