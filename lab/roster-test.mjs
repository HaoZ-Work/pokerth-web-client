import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const url = 'http://127.0.0.1:8787';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const p = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
});
const shot = async (label) => {
  if (process.env.LAB_SHOTS) await p.screenshot({ path: process.env.LAB_SHOTS + label + '.png' });
};
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
try {
  const create = async () => {
    await p.goto(url + '/play');
    await p.locator('#nick').fill('RosterTest');
    await p.locator('button[onclick="App.connect()"]').click();
    // The second visit remembers that the full form is open.
    if (await p.locator('.lab-simple').count()) await p.click('#lab-more');
    await p.locator('#cf-players').fill('6');
    await p.locator('#cf-players').blur();
    await p.locator('#lab-lineup').waitFor();
  };
  // A browser that last used the removed level moves to the default.
  await p.addInitScript(() => {
    if (sessionStorage.getItem('qa')) return;
    sessionStorage.setItem('qa', '1');
    localStorage.setItem('lab.level.v2', '1');
    localStorage.setItem('pth_offline_skill', 'expert');
  });
  await create();
  assert.equal(await p.locator('#lab-lineup').inputValue(), 'mix');
  assert.equal(await p.locator('#cf-skill-pills .active').getAttribute('data-skill'), 'pro');
  assert.match(await p.locator('#lab-level').innerText(), /求解器计算/);
  assert.match(await p.locator('[data-skill="pro"]').innerText(), /主力训练\s+推荐/);
  assert.equal(await p.locator('[data-skill="expert"]').count(), 0);
  await p.click('[data-skill="master"]');
  assert.match(await p.locator('#lab-level').innerText(), /没有求解器/);
  assert(await p.isVisible('#lab-roster'));
  await p.click('[data-skill="pro"]');
  await p.selectOption('#lab-lineup', 'custom');
  await p.locator('#lab-seats select').first().waitFor();
  assert.equal(await p.locator('#lab-seats select').count(), 5);
  const target = ['station', 'station', 'rock', 'lag', 'maniac'];
  for (const [i, value] of target.entries()) await p.locator('#lab-seats select').nth(i).selectOption(value);
  await p.locator('#lab-seats').scrollIntoViewIfNeeded();
  await shot('custom');
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
  await create();
  await p.waitForFunction(() => document.querySelectorAll('#lab-seats select').length === 5);
  assert.deepEqual(
    await p.locator('#lab-seats select').evaluateAll((all) => all.map((e) => e.value)),
    target,
  );
  await p.setViewportSize({ width: 1280, height: 910 });
  await p.locator('#lab-seats').scrollIntoViewIfNeeded();
  await shot('wide');
  await p.evaluate(() => {
    const prev = window.pokerLab.observe;
    window.pokerLab.observe = (s, ev) => {
      prev(s, ev);
      if (ev.type === 'handStart') window.lineup = s.players.slice(1).map((b) => b.arch);
    };
  });
  await p.locator('.cf-create-btn').click();
  await p.waitForFunction(() => !!window.lineup);
  assert.deepEqual(await p.evaluate(() => window.lineup), target);
  assert.deepEqual(errors, []);
  console.log('PASS: solver level default, old level gone, difficulty switch, per-seat configuration, reload, seated styles');
} finally {
  await browser.close();
}
