// Offline simulator only. No website, player database or third-party game connection.
import { OfflineTable, ACT } from '../../public/modules/offline/engine.mjs';
import { decide } from '../../public/modules/offline/bots.mjs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dest = process.argv[2],
  paid = process.argv.includes('--paid');
const names = ['gpt-6.2-sol', 'claude-sonnet-5-6', 'tag', 'maniac'];
const extended = process.argv.includes('--extended');
const deals = extended ? 72 : 24,
  base = extended ? 384944 : 384920,
  stack = 2000,
  bb = 20;
const ceiling = extended ? 1.25 : 0.3;
const filename = dest + '/rounds.jsonl';
const modeFile = dest + '/format.txt';
if (fs.existsSync(modeFile)) assert.equal(fs.readFileSync(modeFile, 'utf8'), String(base));
else fs.writeFileSync(modeFile, String(base));
const cache = new Map(
  (fs.existsSync(filename) ? fs.readFileSync(filename, 'utf8').trim().split('\n').filter(Boolean) : []).map(
    (line) => {
      const r = JSON.parse(line);
      return [r.key, r];
    },
  ),
);
const players = new Map();
// Only public, non-secret Bitwarden item *names* come from the caller.
const files = [process.env.LAB_OPENAI_ITEM, process.env.LAB_ANTHROPIC_ITEM];
function client(id) {
  if (!files[id] || !process.env.LAB_BWS_PROJECT) throw Error('Missing credential registry item names');
  const mapping = files[id] + '=' + (id === 0 ? 'OPENAI_API_KEY' : 'ANTHROPIC_API_KEY');
  const child = spawn(
    os.homedir() + '/.agents/skills/secret-access/scripts/agent-secret',
    [
      'run',
      process.env.LAB_BWS_PROJECT,
      '--map',
      mapping,
      '--',
      'python3',
      '-u',
      fileURLToPath(new URL('provider.py', import.meta.url)),
      names[id],
    ],
    { stdio: ['pipe', 'pipe', 'ignore'] },
  );
  const reader = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  return {
    close: () => child.stdin.end(),
    async ask(query) {
      child.stdin.write(JSON.stringify(query) + '\n');
      const line = await reader.next();
      if (line.done) throw Error('provider unavailable: ' + names[id]);
      return JSON.parse(line.value);
    },
  };
}
function rng(a) {
  return () => {
    let t = (a = (a + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const cards = (xs) => xs.map((c) => '23456789TJQKA'[c % 13] + 'dhsc'[Math.floor(c / 13)]).join('') || '-';
const seats = ['BTN', 'SB', 'BB', 'UTG'];
const seat = (id) => seats[id - 1];
function legal(e) {
  const l = e.legal,
    price = l.maxRaiseTo - e.stack + l.callAmt;
  const opts = l.canCheck ? [{ action: ACT.CHECK }] : [{ action: ACT.FOLD }, { action: ACT.CALL }];
  if (l.canRaise && e.opponents.some((p) => p.stack > 0)) {
    const sizes = [
      l.minRaiseTo,
      ...[0.33, 0.67, 1].map((f) => price + Math.round((l.pot + l.callAmt) * f)),
      l.maxRaiseTo,
    ];
    for (const amountTo of new Set(sizes.map((x) => Math.min(l.maxRaiseTo, Math.max(l.minRaiseTo, x)))))
      opts.push({ action: ACT.RAISE, amountTo });
  }
  return opts;
}
function describe(e) {
  const line = e.publicLine.map((a) => [a.cards, seat(a.id), a.kind, a.to].join(':')).join(' ');
  return [
    seat(e.playerId),
    cards(e.hole),
    cards(e.board),
    e.legal.pot,
    e.stack,
    e.legal.callAmt,
    e.opponents.map((p) => seat(p.id) + ':' + p.stack).join(','),
    line || '-',
    legal(e)
      .map((a, i) => i + '=' + (a.amountTo ? 'raiseTo' + a.amountTo : a.action))
      .join(','),
  ].join('|');
}
function table(rotation, deal) {
  const state = { deal, rotation, moves: [], end: false, turn: null };
  const policy = (i) => (i - 1 + rotation) % 4;
  const bots = seats.map((_, j) => ({
    skill: 'master',
    arch: names[policy(j + 1)],
    rng: rng(195 * (base + deal) + j),
  }));
  const game = new OfflineTable({
    players: seats.map((_, j) => ({ id: j + 1, stack, isBot: true })),
    smallBlind: 10,
    rng: rng(base + deal),
    onEvent: (e) => {
      if (e.type === 'turn') state.turn = e;
      if (e.type === 'handComplete' || e.type === 'gameOver') state.end = true;
    },
  });
  game.start();
  state.advance = (idx) => {
    const e = state.turn,
      actor = policy(e.playerId);
    const menu = legal(e);
    let pick = idx;
    if (actor >= 2) {
      const d = decide(e, bots[e.playerId - 1]);
      if (d.action === 'raise' && menu.some((m) => m.amountTo))
        pick = menu
          .map((m) => Math.abs((m.amountTo ?? Infinity) - d.amountTo))
          .reduce((best, x, i, arr) => (x < arr[best] ? i : best), 0);
      else pick = menu.findIndex((m) => m.action === d.action);
    }
    if (!menu[pick]) {
      state.invalid = true;
      state.end = true;
      return;
    }
    const action = menu[pick];
    state.moves.push({ actor, seat: e.playerId, street: e.gameState, call: e.legal.callAmt, ...action });
    state.turn = null;
    assert(game.act(e.playerId, action.action, action.amountTo));
  };
  state.next = () => {
    while (!state.end && policy(state.turn.playerId) >= 2) state.advance();
    return state.end ? -1 : policy(state.turn.playerId);
  };
  state.record = () => {
    if (state.invalid) return { deal, rotation, invalid: true };
    const net = Array(4);
    for (const p of game.players) net[policy(p.id)] = (p.stack - stack) / bb;
    assert(Math.abs(net.reduce((x, y) => x + y, 0)) < 1e-8);
    return { deal, rotation, net, moves: state.moves };
  };
  return state;
}
const instructions =
  'Play independent four-seat simulated hold’em practice tables. No money or external play. Maximize expected chips. Everyone starts with 2000 chips; blinds 10/20. Preflop UTG first, BTN last postflop. Each row is a separate hand. Pick one allowed integer action index per q. Fields: your seat|your hole cards|visible board|current pot|your remaining stack|call amount|active opponents:remaining stacks|history (number of board cards:seat:move:total committed this street, bet includes raises)|choices. No tools, no explanations.\n';
const cost = (r) => ((r.input || 0) * 2 + (r.output || 0) * 10) / 1e6;
const failedFile = dest + '/failed.jsonl';
const failed = fs.existsSync(failedFile)
  ? fs
      .readFileSync(failedFile, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((s) => JSON.parse(s))
  : [];
let spend = [...cache.values(), ...failed].reduce((s, r) => s + cost(r), 0);

const results = [];
async function ask(id, batch, rotation, wave) {
  const key = [rotation, wave, id].join('/');
  assert.equal(new Set(batch.map((t) => t.deal)).size, batch.length);
  const prompt = instructions + batch.map((t, i) => 'q' + (i + 1) + ' ' + describe(t.turn)).join('\n');
  let r = cache.get(key);
  if (!r) {
    if (!paid) throw Error('Replay requires cached decisions. Live model calls require --paid.');
    if (!players.has(id)) players.set(id, client(id));
    for (const limit of [batch.length > 26 ? 3400 : 1500, 5200]) {
      const reserve = (prompt.length * 2) / 1e6 + (limit * 10) / 1e6 + 0.01;
      spend += reserve;
      if (spend > ceiling) throw Error('Conservative run budget reached');
      r = await players.get(id).ask({ prompt, n: batch.length, limit });
      if (r.input) spend += cost(r) - reserve;
      if (!r.error) break;
      fs.appendFileSync(dest + '/failed.jsonl', JSON.stringify({ key, ...r }) + '\n', { mode: 0o600 });
      console.log(key, r.error, r.output);
      if (r.error !== 'incomplete') throw Error('provider unavailable');
    }
    if (!r.choices) throw Error('incomplete batch');
    r.key = key;
    r.deals = batch.map((t) => t.deal);
    fs.appendFileSync(filename, JSON.stringify(r) + '\n', { mode: 0o600 });
  }
  assert.equal(r.model, names[id]);
  assert.equal(r.choices.length, batch.length);
  assert.deepEqual(
    r.deals,
    batch.map((t) => t.deal),
  );
  cache.set(key, r);
  console.log(key, r.model, r.choices.length, r.ms, r.input, r.output);
  batch.forEach((t, i) => t.advance(r.choices[i]));
}
try {
  for (let rotation = 0; rotation < 4; rotation++) {
    // Never present two copies of a deal to a model in the same request.
    const group = Array.from({ length: deals }, (_, d) => table(rotation, d));
    for (let wave = 0; wave < 80; wave++) {
      const todo = [[], []];
      for (const t of group) {
        const a = t.next();
        if (a >= 0) todo[a].push(t);
      }
      if (!todo[0].length && !todo[1].length) break;
      await Promise.all(todo.map((batch, id) => (batch.length ? ask(id, batch, rotation, wave) : null)));
    }
    assert(group.every((t) => t.end));
    results.push(...group.map((t) => t.record()));
    const usage = [...cache.values()].filter((r) => Number(r.key.split('/')[0]) <= rotation);
    fs.writeFileSync(dest + '/match.json', JSON.stringify({ names, results, usage }), { mode: 0o600 });
    console.log('completed', rotation + 1, 'of 4');
  }
} finally {
  for (const c of players.values()) c.close();
}
