// The app frame: one view at a time, panels inside a view, and dialogs.
const views = ['play', 'account', 'hands', 'stats', 'drill'];
function show() {
  const query = new URLSearchParams(location.search);
  const first = ['sitting', 'session', 'hand'].some((k) => query.has(k)) ? 'hands' : 'play';
  const wanted = location.hash.slice(1);
  const view = views.includes(wanted) ? wanted : first;
  document.body.dataset.view = view;
  for (const a of document.querySelectorAll('#tabs a')) {
    if (a.hash === '#' + view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', show);
show();

// Narrow screens show one panel. Wide screens show all of them.
export function panel(id) {
  const target = document.getElementById(id);
  for (const p of target.parentNode.children) p.classList.toggle('on', p === target);
  const button = document.querySelector('[data-panel="' + id + '"]');
  for (const b of button.parentNode.children) b.setAttribute('aria-pressed', b === button);
}
for (const seg of document.querySelectorAll('.panels-seg')) panel(seg.firstElementChild.dataset.panel);

document.addEventListener('click', (e) => {
  const { target } = e;
  if (target.dataset.panel) panel(target.dataset.panel);
  if (target.dataset.open) document.getElementById(target.dataset.open).showModal();
  // The dialog itself is the target only outside its content box.
  if (target.nodeName === 'DIALOG') {
    const box = target.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) target.close();
  } else if ('close' in target.dataset) target.closest('dialog').close();
});
