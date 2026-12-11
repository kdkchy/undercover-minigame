import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { networkInterfaces } from 'node:os';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { UndercoverGame } from './game.mjs';
import { loadGifCatalog, searchGifs, GIF_DIRECTORY, TARGET_GIFS } from './gif.mjs';

const MAX_HISTORY = 200;
const COOKIE = 'sidequest_session';
const SESSION_TTL = 45_000;
const nicknamePattern = /^[a-zA-Z0-9_-]{2,20}$/;

export function isLocalAddress(address = '') {
  const value = address.toLowerCase().replace(/^::ffff:/, '').split('%')[0];
  if (value === '::1' || /^(fc|fd)[0-9a-f]{2}:/.test(value) || /^fe[89ab][0-9a-f]:/.test(value)) return true;
  const parts = value.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return parts[0] === 127 || parts[0] === 10 || (parts[0] === 192 && parts[1] === 168) || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 169 && parts[1] === 254);
}

export function createChatServer({ gifDirectory = GIF_DIRECTORY, publicOrigin = '' } = {}) {
  if (publicOrigin) {
    let url;
    try { url = new URL(publicOrigin); } catch { /* Validated below. */ }
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('PUBLIC_ORIGIN harus berupa origin HTTP/HTTPS, misalnya https://contoh.ngrok-free.app (tanpa path).');
    }
    publicOrigin = url.origin;
  }
  let gifs = loadGifCatalog(gifDirectory);
  const sessions = new Map();
  const history = [];
  const joins = new Map();
  let sequence = 0;
  let gameRevision = 0;
  const online = () => [...sessions.values()].filter(s => s.streams.size).map(s => ({ nickname: s.nickname }));
  const event = (res, type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  const broadcast = (type, data) => {
    for (const s of sessions.values()) for (const res of s.streams) event(res, type, data);
  };
  const publishMessage = payload => {
    const message = { ...payload, id: ++sequence, time: Date.now() };
    history.push(message);
    if (history.length > MAX_HISTORY) history.shift();
    broadcast('message', message);
  };
  const game = new UndercoverGame({ onEvent: text => publishMessage({ type: 'game-log', text }) });
  const isOnline = id => [...sessions.values()].some(s => s.playerId === id && s.streams.size > 0);
  const gameSnapshot = session => ({ ...game.view(session.playerId, isOnline), revision: gameRevision });
  const sendGame = () => {
    gameRevision++;
    for (const s of sessions.values()) {
      if (!s.streams.size) continue;
      const state = gameSnapshot(s);
      for (const stream of s.streams) event(stream, 'game', state);
    }
  };
  const presence = () => { broadcast('users', online()); sendGame(); };
  const dropSession = key => {
    const session = sessions.get(key);
    if (session) game.remove(session.playerId);
    sessions.delete(key);
  };
  const json = (res, status, value, extra = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
    res.end(JSON.stringify(value));
  };
  const getSession = req => {
    const token = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    return [token, sessions.get(token)];
  };
  async function body(req) {
    if (!req.headers['content-type']?.startsWith('application/json')) throw Object.assign(new Error('Gunakan format JSON.'), { status: 415 });
    let bytes = 0;
    const chunks = [];
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 4096) throw Object.assign(new Error('Pesan terlalu panjang.'), { status: 413 });
      chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString()); }
    catch { throw Object.assign(new Error('Data tidak valid.'), { status: 400 }); }
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      if (!isLocalAddress(req.socket.remoteAddress)) return json(res, 403, { error: 'Ruang ini hanya menerima koneksi dari jaringan lokal.' });
      const path = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'POST') {
        if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== publicOrigin) return json(res, 403, { error: 'Asal permintaan tidak diizinkan.' });
      }
      const secureCookie = publicOrigin.startsWith('https:') && req.headers.origin === publicOrigin ? '; Secure' : '';
      const [token, session] = getSession(req);
      if (req.method === 'GET' && /^\/gifs\/[a-f0-9]{64}\.gif$/.test(path)) {
        if (!session) return json(res, 401, { error: 'Masuk untuk melihat GIF.' });
        gifs = loadGifCatalog(gifDirectory);
        const gif = gifs.find(item => item.url === path);
        if (!gif) return json(res, 404, { error: 'GIF lokal tidak tersedia.' });
        let file;
        try { file = await readFile(join(gifDirectory, `${gif.id}.gif`)); }
        catch { return json(res, 404, { error: 'File GIF tidak ditemukan di server.' }); }
        res.writeHead(200, { 'Content-Type': 'image/gif', 'Content-Length': file.length, 'Cache-Control': 'private, max-age=86400, immutable' });
        return res.end(file);
      }
      if (path === '/gif-credits' && req.method === 'GET') {
        if (!session) return json(res, 401, { error: 'Masuk dulu untuk melihat sumber.' });
        gifs = loadGifCatalog(gifDirectory);
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(`SideQuest — Koleksi GIF lokal\nUntuk chat LAN pribadi/grup.\n\n${gifs.map(gif => `${gif.title}\nSumber: ${gif.repository ?? 'koleksi lokal'}\n${gif.upstream ?? ''}\n`).join('\n')}`);
      }
      if (path === '/api/session' && req.method === 'GET') {
        return json(res, 200, { nickname: session?.nickname ?? null, connections: session?.streams.size ?? 0 });
      }
      if (path === '/api/join' && req.method === 'POST') {
        const data = await body(req);
        const nickname = typeof data?.nickname === 'string' ? data.nickname.trim() : '';
        if (!nicknamePattern.test(nickname)) return json(res, 400, { error: 'Nickname 2–20 karakter: huruf, angka, _ atau -.' });
        if (session?.nickname === nickname) return json(res, 200, { nickname });
        const ip = req.socket.remoteAddress;
        const attempts = joins.get(ip) ?? { count: 0, until: Date.now() + 60_000 };
        if (attempts.until < Date.now()) { attempts.count = 0; attempts.until = Date.now() + 60_000; }
        joins.set(ip, attempts);
        if (++attempts.count > 20) return json(res, 429, { error: 'Terlalu sering masuk. Coba satu menit lagi.' });
        for (const [key, s] of sessions) if (!s.streams.size && Date.now() - s.lastSeen > SESSION_TTL) dropSession(key);
        if ([...sessions.values()].some(s => s !== session && s.nickname.toLowerCase() === nickname.toLowerCase())) return json(res, 409, { error: 'Nickname sedang dipakai. Coba nama lain.' });
        if (!session && sessions.size >= 100) return json(res, 503, { error: 'Ruang penuh. Coba lagi nanti.' });
        if (session) {
          session.nickname = nickname;
          game.rename(session.playerId, nickname);
          session.lastSeen = Date.now();
          for (const stream of session.streams) event(stream, 'identity', { nickname });
          presence();
          return json(res, 200, { nickname });
        }
        const key = randomBytes(32).toString('hex');
        sessions.set(key, { nickname, playerId: randomBytes(12).toString('hex'), streams: new Set(), lastSeen: Date.now(), lastSent: 0 });
        sendGame();
        return json(res, 200, { nickname }, { 'Set-Cookie': `${COOKIE}=${key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${secureCookie}` });
      }
      if (path === '/api/events' && req.method === 'GET') {
        if (!session) return json(res, 401, { error: 'Masuk dengan nickname dulu.' });
        if (session.streams.size >= 5) return json(res, 429, { error: 'Terlalu banyak tab terbuka.' });
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        session.streams.add(res);
        event(res, 'ready', { nickname: session.nickname, messages: history });
        presence();
        const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 15_000);
        res.on('close', () => { clearInterval(heartbeat); session.streams.delete(res); session.lastSeen = Date.now(); presence(); });
        return;
      }
      if (path === '/api/message' && req.method === 'POST') {
        if (!session) return json(res, 401, { error: 'Sesi berakhir. Masuk lagi ya.' });
        const data = await body(req);
        const text = typeof data?.text === 'string' ? data.text.trim() : '';
        if (!text || text.length > 1000) return json(res, 400, { error: 'Pesan harus berisi 1–1.000 karakter.' });
        if (Date.now() - session.lastSent < 600) return json(res, 429, { error: 'Pelan sedikit, kirim lagi sebentar.' });
        session.lastSent = session.lastSeen = Date.now();
        publishMessage({ nickname: session.nickname, text });
        return json(res, 201, { ok: true });
      }
      if (path === '/api/gifs' && req.method === 'GET') {
        if (!session) return json(res, 401, { error: 'Masuk dengan nickname dulu.' });
        gifs = loadGifCatalog(gifDirectory);
        const query = new URL(req.url, 'http://localhost').searchParams.get('q') ?? '';
        return json(res, 200, { items: searchGifs(query.slice(0, 80), gifs), source: 'local', available: gifs.length, target: TARGET_GIFS });
      }
      if (path === '/api/gif' && req.method === 'POST') {
        if (!session) return json(res, 401, { error: 'Masuk dengan nickname dulu.' });
        const data = await body(req);
        gifs = loadGifCatalog(gifDirectory);
        const gif = gifs.find(item => item.id === data?.id);
        if (!gif) return json(res, 400, { error: 'Pilih GIF dari koleksi yang tersedia.' });
        if (sessions.get(token) !== session) return json(res, 401, { error: 'Sesi berakhir. Masuk lagi ya.' });
        if (Date.now() - session.lastSent < 600) return json(res, 429, { error: 'Pelan sedikit, kirim lagi sebentar.' });
        session.lastSent = session.lastSeen = Date.now();
        publishMessage({ nickname: session.nickname, text: '', gif: { id: gif.id, url: gif.url, title: gif.title, source: gif.source, width: gif.width, height: gif.height } });
        return json(res, 201, { ok: true });
      }
      if (path === '/api/game' && (req.method === 'GET' || req.method === 'POST')) {
        if (!session) return json(res, 401, { error: 'Masuk dengan nickname dulu.' });
        if (req.method === 'POST') {
          const data = await body(req);
          game.action(session.playerId, session.nickname, data, isOnline);
          session.lastSeen = Date.now();
          sendGame();
        }
        return json(res, 200, gameSnapshot(session));
      }
      if (path === '/api/leave' && req.method === 'POST') {
        if (session) {
          dropSession(token);
          for (const stream of session.streams) { event(stream, 'signedout', {}); stream.end(); }
          presence();
        }
        return json(res, 200, { ok: true }, { 'Set-Cookie': `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookie}` });
      }
      const files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'], '/favicon.svg': ['favicon.svg', 'image/svg+xml'] };
      if (req.method === 'GET' && files[path]) {
        const [name, type] = files[path];
        const content = await readFile(new URL(`./public/${name}`, import.meta.url));
        res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-cache' });
        return res.end(content);
      }
      json(res, 404, { error: 'Tidak ditemukan.' });
    } catch (error) {
      if (!res.headersSent) json(res, error.status ?? 500, { error: error.status ? error.message : 'Server bermasalah. Coba lagi.' });
      else res.end();
    }
  });
  const cleanup = setInterval(() => {
    let changed = false;
    for (const [key, s] of sessions) if (!s.streams.size && Date.now() - s.lastSeen > SESSION_TTL) { dropSession(key); changed = true; }
    if (changed) sendGame();
    for (const [ip, entry] of joins) if (entry.until < Date.now()) joins.delete(ip);
  }, 10_000);
  cleanup.unref();
  server.refreshGifs = () => {
    gifs = loadGifCatalog(gifDirectory);
    broadcast('gifs-ready', { available: gifs.length, target: TARGET_GIFS });
  };
  server.on('close', () => clearInterval(cleanup));
  server.shutdown = () => {
    for (const s of sessions.values()) for (const stream of s.streams) stream.end();
    server.close();
    server.closeIdleConnections();
  };
  return server;
}

export function startServer() {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '0.0.0.0';
  const publicOrigin = process.env.PUBLIC_ORIGIN ?? '';
  const server = createChatServer({ publicOrigin });
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} sedang dipakai. Coba: PORT=3001 npm start` : error.message);
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    console.log(`\n  SIDEQUEST / LAN CHAT\n  Lokal:  http://localhost:${port}`);
    if (publicOrigin) console.log(`  Publik: ${new URL(publicOrigin).origin}`);
    for (const addresses of Object.values(networkInterfaces())) for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) console.log(`  Wi-Fi:  http://${address.address}:${port}`);
    }
    console.log('\n  Bagikan alamat Wi-Fi ke teman di jaringan yang sama.\n  Ctrl+C untuk berhenti. Pesan akan dihapus saat server berhenti.\n');
  });
  process.on('SIGINT', () => server.shutdown());
  process.on('SIGTERM', () => server.shutdown());
  return server;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) startServer();
