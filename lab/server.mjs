import { coachOptions } from '../public/lab/coach-options.mjs';
import { coach } from './coach.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { insertHands } from './hands.mjs';
import { getBankroll, mutateBankroll } from './bankroll.mjs';

const port = Number(process.env.LAB_PORT || 8786);
if (process.env.LAB_TEST_DB && (process.env.LAB_TEST_DB !== 'poker_lab_test' || process.env.LAB_TAILNET))
  throw Error('Test database is loopback-only');
const root = path.resolve('public');
const pool = new pg.Pool({
  host: path.join(os.homedir(), '.local/share/poker-lab'),
  port: 55486,
  user: 'pokerlab',
  database: process.env.LAB_TEST_DB || 'poker',
  max: 6,
  connectionTimeoutMillis: 4000,
});
pool.on('error', (e) => console.warn('DB disconnect', e.code));
await pool.query('SELECT id FROM training_hand LIMIT 1');
const mime = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  wasm: 'application/wasm',
  png: 'image/png',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  txt: 'text/plain',
};
const listeners = ['127.0.0.1'];
let allowed = new Set();
function refreshPeers() {
  const d = JSON.parse(execFileSync('tailscale', ['status', '--json'], { timeout: 4000, maxBuffer: 4e6 }));
  if (!d.Self?.UserID || d.BackendState !== 'Running') throw Error('Tailscale unavailable');
  const ip = d.Self.TailscaleIPs.find((x) => !x.includes(':'));
  if (!ip || (listeners[1] && listeners[1] !== ip)) throw Error('Invalid tailnet IP');
  listeners[1] = ip;
  allowed = new Set([
    ip,
    ...Object.values(d.Peer)
      .filter((p) => p.UserID === d.Self.UserID)
      .flatMap((p) => p.TailscaleIPs),
  ]);
}
if (process.env.LAB_TAILNET === '1') {
  refreshPeers();
  setInterval(() => {
    try {
      refreshPeers();
    } catch {
      allowed.clear();
    }
  }, 30000);
}
async function serve(req, res) {
  const addr = req.socket.remoteAddress,
    host = req.headers.host;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Security-Policy',
    "frame-ancestors 'none'; connect-src 'self' blob: data:; form-action 'self'; base-uri 'none'",
  );
  res.setHeader('Referrer-Policy', 'no-referrer');
  const send = (v, code = 200) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(v));
  };
  if (
    (addr !== '127.0.0.1' && !allowed.has(addr)) ||
    ![...listeners, 'localhost'].some((ip) => host === ip + ':' + port) ||
    (req.headers.origin && req.headers.origin !== 'http://' + host) ||
    (req.headers['sec-fetch-site'] === 'cross-site' && req.headers['sec-fetch-mode'] !== 'navigate')
  )
    return send({}, 403);
  const url = new URL(req.url, 'http://localhost'),
    p = decodeURIComponent(url.pathname);
  // No analytics, forum relay or online game proxy in a private installation.
  if (p === '/__visit') return send({});
  if (p === '/__ver') return send({ v: 1 });
  if (p === '/api/forumfeed' || p === '/api/events') return send({ items: [], events: [] });
  if (p === '/api/botfile') return send([]);
  if (req.method === 'POST' && /^\/api\/coach\/(?:session\/)?\d+$/.test(p)) {
    if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json')
      return send({}, 403);
    const chunks = [];
    let size = 0;
    for await (const b of req) {
      if ((size += b.length) > 1024) return send({}, 413);
      chunks.push(b);
    }
    let options;
    try {
      options = coachOptions(JSON.parse(Buffer.concat(chunks).toString()));
    } catch {}
    if (!options) return send({ error: 'invalid_coach_options' }, 400);
    const id = p.split('/').pop();
    const session = p.startsWith('/api/coach/session/');
    const { rows } = await pool.query(
      session
        ? `SELECT h.hand_no,h.players,h.position,h.vpip,h.pfr,h.net::float8 AS net,h.record
      FROM training_hand AS last JOIN training_hand AS h USING (session_key,game_no,hero)
      WHERE last.id=$1 AND last.place IS NOT NULL AND h.hand_no<=last.hand_no ORDER BY h.hand_no`
        : 'SELECT record FROM training_hand WHERE id=$1',
      [id],
    );
    if (!rows.length) return send({}, 404);
    try {
      const answer = session ? coach('session.' + id, rows, options) : coach(id, rows[0].record, options);
      if (!answer) return send({}, 429);
      return send(await answer);
    } catch {
      return send({ error: 'coach_unavailable' }, 503);
    }
  }
  if (req.method === 'POST' && /^\/api\/bankroll(?:\/close|\/sittings(?:\/\d+\/(?:start|buys|close))?)?$/.test(p)) {
    if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json')
      return send({}, 403);
    const chunks = [];
    let size = 0;
    for await (const b of req) {
      if ((size += b.length) > 16384) return send({}, 413);
      chunks.push(b);
    }
    try {
      return send(await mutateBankroll(pool, p, JSON.parse(Buffer.concat(chunks).toString())));
    } catch (e) {
      if (e instanceof SyntaxError) return send({ error: 'invalid' }, 400);
      if (e.status) return send({ error: e.message }, e.status);
      throw e;
    }
  }
  if (req.method === 'POST' && p === '/api/hands') {
    if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json')
      return send({}, 403);
    const chunks = [];
    let size = 0;
    for await (const b of req) {
      if ((size += b.length) > 4e6) return send({}, 413);
      chunks.push(b);
    }
    try {
      return send({ added: await insertHands(pool, JSON.parse(Buffer.concat(chunks).toString())) });
    } catch (e) {
      if (e.code && !/^2[23]/.test(e.code)) throw e;
      return send({ error: 'invalid' }, 422);
    }
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send({}, 405);
  if (p === '/api/health') {
    await pool.query('SELECT 1');
    return send({ ok: true });
  }
  if (p === '/api/bankroll') {
    try {
      const id = url.searchParams.get('sitting');
      if (id !== null && !/^\d+$/.test(id)) return send({ error: 'invalid' }, 400);
      return send(await getBankroll(pool, url.searchParams.get('hero'), id === null ? null : Number(id)));
    } catch (e) {
      if (e.status) return send({ error: e.message }, e.status);
      throw e;
    }
  }
  if (p === '/api/archive') {
    const sid = url.searchParams.get('session'),
      game = Number(url.searchParams.get('game'));
    if (!/^\d{4}-\d\d-\d\d_\d{6}$/.test(sid) || !Number.isSafeInteger(game) || game < 1 || game > 2147483647)
      return send({}, 400);
    const { rows } = await pool.query(
      `SELECT hand_no,place,hero,jsonb_array_length(record->'actions') AS events
      FROM training_hand WHERE session_key=$1 AND game_no=$2 AND source='live' ORDER BY hand_no`,
      [sid, game],
    );
    return send(rows);
  }
  if (p === '/api/overview') {
    const data =
      await pool.query(`SELECT h.id,session_key AS sid,game_no AS game,hand_no AS num,played_at AS at,
      source,hero,h.players AS n,position AS pos,big_blind AS bb,net::float8, vpip,pfr,won,showdown AS sd,
      raises,calls,all_in,h.place,record->'hand'->'Seat_1_Card_1' AS a,record->'hand'->'Seat_1_Card_2' AS b,
      record->'hand'->'Seat_1_Cash' AS stack, record->'meta'->>'skill' AS skill,record->'meta'->>'finish' AS finish,
      sitting_id,COALESCE(s.kind,'free') AS mode
      FROM training_hand h LEFT JOIN sitting s ON s.id=h.sitting_id ORDER BY played_at,session_key,game_no,hand_no`);
    return send(data.rows);
  }
  if (/^\/api\/hands\/\d+$/.test(p)) {
    const { rows } = await pool.query('SELECT record FROM training_hand WHERE id=$1', [p.split('/').pop()]);
    return rows.length ? send(rows[0].record) : send({}, 404);
  }
  if (p === '/app-config') return send({ modes: { offline: true, pokerthnet: false, lan: false } });
  if (p === '/play' && url.searchParams.get('go') !== 'train') {
    url.searchParams.set('go', 'train');
    res.writeHead(302, { Location: '/play?' + url.searchParams });
    return res.end();
  }
  if (p === '/play' || p === '/pokerth-client.html') {
    const html = fs
      .readFileSync(path.join(root, 'pokerth-client.html'), 'utf8')
      .replace(
        '<!--__LIVE_BOOT__-->',
        '<script src="/lab/boot.js"></script><link rel="stylesheet" href="/lab/play.css">',
      )
      .replace(/if \('serviceWorker' in navigator/g, "if (false && 'serviceWorker' in navigator")
      .replace('</body>', '<script type="module" src="/lab/collect.mjs"></script></body>');
    res.writeHead(200, { 'Content-Type': mime.html });
    return res.end(html);
  }
  const file = path.resolve(root, '.' + (p === '/' ? '/lab/index.html' : p));
  const ext = path.extname(file).slice(1);
  const type = Object.hasOwn(mime, ext) ? mime[ext] : null;
  if (
    !file.startsWith(root + '/') ||
    !type ||
    ['/sw.js', '/admin.html'].includes(p) ||
    !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
  )
    return send({}, 404);
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res);
}
for (const addr of listeners)
  http
    .createServer((q, s) =>
      serve(q, s).catch((e) => {
        console.warn('Request failed', e.code || e.name);
        if (!s.headersSent) s.writeHead(503);
        s.end();
      }),
    )
    .listen(port, addr, () => console.log('Poker Lab listening on', addr, port));
