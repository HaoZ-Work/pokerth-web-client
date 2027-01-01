// One window for every way to stop: leave for good, or save and come back.
import { bankrollError, bankrollRequest } from './bankroll-api.mjs';
import { accountPage } from './saves.mjs';
import { drain } from './sync.mjs';

const chips = (n) => n.toLocaleString('zh-CN');
const signed = (n) => (n > 0 ? '+' : '') + chips(n);
const dialog = document.createElement('dialog');
dialog.id = 'lab-quit';
dialog.setAttribute('aria-labelledby', 'lab-quit-title');
document.body.append(dialog);
const add = (tag, copy, cls = '') => {
  const node = document.createElement(tag);
  node.textContent = copy;
  node.className = cls;
  dialog.append(node);
  return node;
};

// `table` comes from checkpoint.mjs: { server, meta, plan, pause, discard, mark }.
export function openQuit({ server, meta, plan, pause, discard, mark }) {
  if (dialog.open) return;
  const me = server.meId, h = server.table.h;
  const over = Number.isInteger(meta.net);
  const folded = over || h.folded[me];
  const allin = !folded && h.allin[me];
  // The engine knows the result before the cards are shown. Do not give it away.
  const hidden = over && !document.getElementById('st-leave');
  const button = (copy, cls, fn) => {
    const b = add('button', copy, cls);
    b.type = 'button';
    b.onclick = fn;
    return b;
  };
  const leave = (how) => () => {
    dialog.close();
    server.leaveAfterHand(how);
    mark();
    document.getElementById('st-leave')?.click();
  };
  dialog.replaceChildren();
  const title = add('h2', '');
  title.id = 'lab-quit-title';
  const error = document.createElement('p');
  error.role = 'status';
  const forfeit = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      await drain();
      if (plan) await bankrollRequest('/sittings/' + plan.id + '/close', { hands: meta.num - (over ? 0 : 1), forced: true });
    } catch (err) {
      if (err.message !== 'closed') {
        error.textContent = bankrollError(err);
        b.disabled = false;
        return;
      }
    }
    discard();
    location.replace(plan ? accountPage(plan.hero) : '/');
  };
  if (plan?.kind === 'cash') {
    const stack = server._stackOf(me);
    const result = meta.sittingNet + (over ? 0 : stack - meta.stack);
    title.textContent = '离开这桌？';
    add('p', hidden ? '这手马上打完，看完结果就离桌。' : allin ? '你已经全下，要等这手打完才能离桌。' :
      '现在走，带回 ' + chips(stack) + ' 筹码，本次盈亏 ' + signed(result) + '。' +
      (folded ? '' : '这手已经放进底池的筹码拿不回来。'));
    button(hidden || allin ? '打完这手就离桌' : folded ? '现在离桌' : '弃牌并离桌', 'main', leave(allin ? 'hand' : 'fold'));
    if (!folded && !allin) button('打完这手再离桌', '', leave('hand'));
  } else if (plan) {
    title.textContent = '退出这场锦标赛？';
    add('p', '现在退赛，报名费 ' + chips(plan.buy_in) + ' 不退，也没有奖金。想保住这场，就先保存。');
    button('保存，下次继续', 'main', pause);
    button('退赛', '', forfeit);
  } else {
    title.textContent = '结束这场练习？';
    add('p', '已经打完的手牌都留在训练手记里' + (over ? '。' : '，没打完的这一手不记录。'));
    button('结束这场', 'main', forfeit);
  }
  if (plan?.kind !== 'sng') button('保存，下次继续', '', pause);
  button('继续打', '', () => {
    dialog.close();
    server.leaving = null;
    mark();
  });
  dialog.append(error);
  dialog.showModal();
}
