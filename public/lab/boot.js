window.pokerLabPlay = new URLSearchParams(location.search);
try {
  if (!['expert', 'master'].includes(localStorage.getItem('pth_offline_skill')))
    localStorage.setItem('pth_offline_skill', 'master');
  for (const key of ['pause_hands', 'winner_popup', 'stats_track']) localStorage.setItem('pth_' + key, '1');
  for (const [k, v] of Object.entries({
    lang: 'zh',
    guide_offered: '1',
    bak_auto: '0',
    nick: 'Hero',
    offline_nick: 'Hero',
    offline_skill: 'master',
  })) {
    if (!localStorage.getItem('pth_' + k)) localStorage.setItem('pth_' + k, v);
  }
} catch {}
