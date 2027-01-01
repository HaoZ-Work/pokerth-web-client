import { bankrollError, bankrollRequest, requestKey } from './bankroll-api.mjs';
import { accountPage } from './saves.mjs';
import { drain } from './sync.mjs';

const chips = (n) => n.toLocaleString('zh-CN');
const signed = (n) => (n > 0 ? '+' : '') + chips(n);
const element = (parent, tag, content = '') => {
  const node = document.createElement(tag);
  node.textContent = content;
  parent.append(node);
  return node;
};

export function cashSettlement(panel, footer, cont, next, hero) {
  const { meta, account, server } = window.pokerLab.cashContext();
  const plan = window.pokerLab.tablePlan();
  const hands = meta.num;
  const path = '/sittings/' + plan.id;
  const keyName = 'lab.rebuy.' + plan.id;
  let retry;
  try {
    retry = JSON.parse(localStorage.getItem(keyName));
    if (retry?.hands !== hands) retry = null;
  } catch {}
  let stack = hero.stack;
  let result = meta.sittingNet;
  let equity = account.equity - plan.result + result;
  let stopped = meta.stopReached || plan.stop_reached;
  const remind = !!meta.stopNow;
  let busy = false;
  let mutated = false;

  const strip = document.createElement('dl');
  strip.className = 'st-account';
  panel.querySelector('.st-meta').after(strip);
  const fields = ['桌上筹码', '账户净值', '本次盈亏', '止损线'].map((name) => {
    const row = element(strip, 'div');
    element(row, 'dt', name);
    return element(row, 'dd');
  });
  const stop = element(panel, 'p', '已亏 ' + chips(-meta.sittingNet) + '，到了你定的止损线 ' + chips(plan.stop_loss) + '。走不走，你来定。');
  stop.className = 'st-stop';
  stop.role = 'status';
  strip.after(stop);

  const leave = element(footer, 'button', '离桌');
  leave.id = 'st-leave';
  leave.className = 'st-save';
  const buy = element(footer, 'button', '补码');
  const message = element(panel, 'p');
  message.className = 'st-cash-message';
  message.role = 'status';
  const form = element(panel, 'form');
  form.className = 'st-buy';
  const label = element(form, 'label', '补码金额');
  const amount = element(label, 'input');
  amount.name = 'amount';
  amount.type = 'number';
  amount.step = '1';
  amount.required = true;
  const share = element(form, 'p');
  share.setAttribute('aria-live', 'polite');
  const submit = element(form, 'button', '确认补码');
  submit.type = 'submit';
  form.hidden = true;
  footer.after(form, message);
  const updateShare = () => {
    share.textContent = equity > 0 ? '占账户 ' + (100 * Number(amount.value) / equity).toFixed(1) + '%' : '账户净值不足';
  };
  amount.oninput = updateShare;
  const draw = () => {
    [stack, equity, result, -plan.stop_loss].forEach((n, i) => { fields[i].textContent = i >= 2 ? signed(n) : chips(n); });
    stop.hidden = !remind;
    fields[3].classList.toggle('reached', stopped);
    cont.hidden = stack <= 0;
    cont.disabled = busy || !!retry;
    leave.disabled = busy;
    buy.className = stack <= 0 ? 'winner-dismiss' : 'st-save';
    amount.min = String(Math.max(1, 100 * plan.small_blind - stack));
    amount.max = String(Math.min(300 * plan.small_blind, equity) - stack);
    buy.disabled = busy || (!retry && Number(amount.max) < Number(amount.min));
    if (buy.disabled && !busy) buy.title = '账户净值不足，或已达到桌上筹码上限';
    else buy.removeAttribute('title');
    submit.disabled = busy;
    updateShare();
  };
  const refresh = async () => {
    const a = await bankrollRequest('?sitting=' + plan.id);
    const s = a.sitting;
    if (s?.id !== plan.id) throw Error('closed');
    if (s.hands !== hands || mutated) return;
    equity = a.equity;
    result = s.result;
    stopped ||= s.stop_reached;
    stack = s.stack;
    if (stack !== hero.stack) server.cashNextStack = stack;
    draw();
  };
  if (plan.hands === hands) {
    stack = plan.stack;
    if (stack !== hero.stack) server.cashNextStack = stack;
  }
  draw();
  refresh().catch(() => {});
  if (retry) message.textContent = '上次补码结果还未确认，请重试补码。';

  const run = async (fn) => {
    if (busy) return;
    busy = true;
    mutated = true;
    message.textContent = '';
    draw();
    try {
      await drain();
      await fn();
    } catch (e) {
      message.textContent = bankrollError(e);
    } finally {
      busy = false;
      draw();
    }
  };
  leave.onclick = () => run(async () => {
    await bankrollRequest(path + '/close', { hands });
    window.pokerLab.closeSitting();
    localStorage.removeItem(keyName);
    location.replace(accountPage(plan.hero));
  });
  buy.onclick = () => {
    form.hidden = !form.hidden;
    if (form.hidden) return;
    if (retry) amount.value = retry.amount;
    else amount.value = Math.max(Number(amount.min), Math.min(Number(amount.max), plan.first_buy_in - stack));
    amount.readOnly = !!retry;
    updateShare();
    amount.focus();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    run(async () => {
      retry ??= { key: requestKey(), hands, amount: Number(amount.value) };
      localStorage.setItem(keyName, JSON.stringify(retry));
      try {
        const accepted = await bankrollRequest(path + '/buys', retry);
        server.cashNextStack = stack = accepted.stack;
      } catch (error) {
        if (error.status) {
          localStorage.removeItem(keyName);
          retry = null;
          amount.readOnly = false;
        }
        throw error;
      }
      localStorage.removeItem(keyName);
      retry = null;
      amount.readOnly = false;
      form.hidden = true;
      message.textContent = '已补码，继续后开始下一手。';
    });
  };
  // The player already chose to go. The hand must be recorded first.
  const go = (tries) => {
    if (!server.leaving || server.stopped || !leave.isConnected) return;
    if (meta.sent) leave.click();
    else if (tries) setTimeout(go, 100, tries - 1);
  };
  go(80);
  cont.onclick = () => {
    server.leaving = null;
    if (busy || retry || stack <= 0) return;
    cont.disabled = true;
    next();
  };
}
