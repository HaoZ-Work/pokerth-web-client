try {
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
