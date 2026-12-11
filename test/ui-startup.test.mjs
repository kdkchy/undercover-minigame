import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createChatServer } from '../server.mjs';
import { UndercoverGame } from '../game.mjs';
import { gifFixture } from './gif-fixture.mjs';
import { request, cookieOf } from './http-helper.mjs';

// Run the shipped browser entrypoint against the HTTP handlers, using a minimal
// DOM and EventSource transport. This verifies startup/bindings, not rendering.
async function browserHarness(t, { legacy = false } = {}) {
  const { directory } = gifFixture(t);
  const server = createChatServer({ gifDirectory: directory });
  const streams = [];
  t.after(() => { for (const stream of streams) stream.end(); server.emit('close'); });
  const joined = await request(server, '/api/join', { method: 'POST', data: { nickname: 'sikocak' } });
  const cookie = cookieOf(joined);
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const script = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const elements = new Map();
  const document = { activeElement: null, hidden: false, addEventListener() {}, getElementById: id => elements.get(id) ?? null };
  class Element {
    constructor(tagName = 'div', attrs = '') {
      this.tagName = tagName; this.hidden = /\bhidden\b/.test(attrs); this.disabled = false;
      this.textContent = ''; this.value = ''; this.children = []; this.listeners = new Map();
      this.attributes = new Map(); this.scrollHeight = 100; this.clientHeight = 100; this.scrollTop = 0;
    }
    addEventListener(type, callback) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), callback]); }
    async fire(type) { for (const callback of this.listeners.get(type) ?? []) await callback({ preventDefault() {} }); }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this.attributes.set(name, value); }
    removeAttribute(name) { this.attributes.delete(name); }
    querySelectorAll() { return []; }
    focus() { document.activeElement = this; }
  }
  document.createElement = tag => new Element(tag);
  for (const match of html.matchAll(/<([a-zA-Z0-9-]+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) elements.set(match[3], new Element(match[1], match[2]));
  class EventSource {
    static OPEN = 1;
    constructor() {
      this.readyState = 1; this.listeners = new Map();
      request(server, '/api/events', { cookie }).then(stream => {
        streams.push(stream);
        let delivered = 0;
        const drain = () => {
          const blocks = stream.data.split('\n\n');
          while (delivered < blocks.length - 1) {
            const match = blocks[delivered++].match(/^event: (\S+)\ndata: (.*)$/s);
            if (match) for (const callback of this.listeners.get(match[1]) ?? []) callback({ data: match[2] });
          }
        };
        stream.on('data', drain);
        drain();
      });
    }
    addEventListener(type, callback) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), callback]); }
    close() { this.readyState = 2; }
  }
  const context = {
    document, EventSource, confirm: () => true,
    localStorage: { getItem: () => null, setItem() {} },
    location: { hostname: '192.168.0.1', origin: 'http://192.168.0.1:3000' },
    navigator: {},
    fetch: async (path, init = {}) => {
      if (legacy && path === '/api/game') return { ok: false, status: 404, json: async () => ({ error: 'Tidak ditemukan.' }) };
      const response = await request(server, path, { cookie, method: init.method ?? 'GET', ...(init.body ? { data: JSON.parse(init.body) } : {}) });
      return { ok: response.statusCode < 400, status: response.statusCode, json: async () => response.json() };
    },
  };
  // Legacy servers send no game events, but still send chat ready events.
  if (legacy) {
    const base = EventSource.prototype.addEventListener;
    EventSource.prototype.addEventListener = function(type, callback) { if (type !== 'game') base.call(this, type, callback); };
  }
  context.window = context;
  runInNewContext(script, context, { filename: 'public/app.js' });
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };
  await settle();
  return { context, elements, html, settle };
}

test('game and chat stay visible together; chat sends and receives without switching views', async t => {
  const { context, elements, html, settle } = await browserHarness(t);
  const el = id => elements.get(id);
  assert.ok(context.gameUI, 'game UI is initialized by the same script as chat');
  assert.ok(!html.includes('/game-ui.js') && !html.includes('/game.css'), 'boot must not depend on routes absent from the old server');
  assert.equal(el('game-pane').hidden, false);
  assert.equal(el('log').hidden, false);
  assert.equal(el('chat-input').hidden, false);
  assert.equal(el('chat-heading').hidden, false);
  assert.equal(el('room-layout').className, 'room-layout playing');
  assert.ok(!elements.has('tab-chat') && !elements.has('tab-game'));
  assert.equal(el('game-join').hidden, false);
  assert.match(el('game-status').textContent, /Gabung game/);
  await el('game-join').fire('click'); await settle();
  assert.match(el('game-status').textContent, /Kamu host/);
  assert.ok(el('messages').children.some(row => row.className === 'message game-event' && row.children[1]?.children[0]?.tagName === 'em'), 'official game logs use italic semantic markup');
  assert.equal(el('game-start').hidden, false);
  assert.equal(el('game-start').disabled, true, 'start waits for four players');
  el('message').value = 'Halo dari layar game';
  await el('message-form').fire('submit'); await settle();
  assert.ok(el('messages').children.some(row => row.children[1]?.children[1]?.textContent === 'Halo dari layar game'));
  assert.equal(el('message').value, '');
  assert.equal(el('game-pane').hidden, false);
  assert.equal(el('log').hidden, false);
  el('message').value = '/leave';
  await el('message-form').fire('submit'); await settle();
  assert.equal(el('game-pane').hidden, true);
  assert.equal(el('chat-input').hidden, true);
  assert.equal(el('welcome').hidden, false);
  assert.equal(el('room-layout').className, 'room-layout');
});

test('an old running server shows restart instructions instead of an inert game tab', async t => {
  const { elements } = await browserHarness(t, { legacy: true });
  const el = id => elements.get(id);
  assert.equal(el('game-pane').hidden, false);
  assert.equal(el('log').hidden, false);
  assert.match(el('game-error').textContent, /Ctrl\+C/);
  assert.match(el('game-error').textContent, /npm start/);
  assert.equal(el('game-retry').hidden, false);
  assert.equal(el('game-retry').disabled, false);
  assert.equal(el('log').hidden, false, 'chat remains usable during a server version mismatch');
});

test('White elimination has a public label; final reveal lists every role and word without losing chat drafts', async t => {
  const { context, elements } = await browserHarness(t);
  const el = id => elements.get(id);
  const game = new UndercoverGame();
  for (let i = 0; i < 4; i++) game.add(`p${i}`, `player${i}`);
  game.start();
  const white = game.players.find(p => p.role === 'mrwhite');
  el('message').value = 'draft diskusi';
  while (game.phase === 'clues') game.clue(game.turnId, 'petunjuk');
  const alive = [...game.alive];
  for (const player of alive) game.vote(player.id, player.id === white.id ? alive.find(p => p.id !== white.id).id : white.id);
  context.gameUI.render({ ...game.view(white.id), revision: 100 });
  assert.equal(el('white-reveal').hidden, false);
  assert.match(el('white-description').textContent, new RegExp(`${white.nickname}.*Mr. White`));
  assert.match(el('white-description').textContent, /Kamu punya satu kesempatan/);
  assert.equal(el('guess-form').hidden, false);
  assert.ok(el('game-players').children.some(row => row.children.some(item => item.className === 'role-badge' && item.textContent === 'Mr. White')));
  assert.equal(el('game-result').hidden, true);
  assert.equal(el('result-players').children.length, 0, 'other words stay private during White’s guess');
  game.guess(white.id, game.words[0]);
  context.gameUI.render({ ...game.view(white.id), revision: 101 });
  assert.equal(el('white-reveal').hidden, true);
  assert.equal(el('game-result').hidden, false);
  assert.equal(el('game-roster').hidden, true);
  const rows = el('result-players').children;
  assert.equal(rows.length, 4);
  const roles = { villager: 'Villager', undercover: 'Undercover', mrwhite: 'Mr. White' };
  for (const player of game.players) {
    const row = rows.find(row => row.children[0].textContent === player.nickname);
    assert.equal(row.children[1].textContent, roles[player.role]);
    assert.equal(row.children[2].textContent, player.role === 'mrwhite' ? 'Tanpa kata' : player.word);
  }
  assert.equal(el('message').value, 'draft diskusi');
  assert.equal(el('chat-input').hidden, false);
  assert.equal(el('log').hidden, false);
  game.reset();
  context.gameUI.render({ ...game.view(white.id), revision: 102 });
  assert.equal(el('game-result').hidden, true);
  assert.equal(el('result-players').children.length, 0);
  assert.equal(el('message').value, 'draft diskusi');
});

test('GIF picker searches existing reactions and sends with one click while preserving draft', async t => {
  const { elements, settle } = await browserHarness(t);
  const el = id => elements.get(id);
  assert.ok(!elements.has('gif-file'), 'no device upload picker');
  el('message').value = 'draft jangan hilang';
  await el('gif-attach').fire('click'); await settle();
  assert.equal(el('gif-picker').hidden, false);
  assert.ok(el('gif-grid').children.length >= 12);
  el('gif-search').value = 'ketawa';
  await el('gif-search').fire('input');
  assert.equal(el('gif-grid').children.length, 1);
  const option = el('gif-grid').children[0];
  assert.equal(option.children[1].textContent, 'Ketawa');
  await option.fire('click'); await settle();
  assert.equal(el('gif-picker').hidden, true);
  assert.equal(el('send-error').textContent, '');
  assert.equal(el('message').value, 'draft jangan hilang');
  assert.equal(el('announcement').textContent, 'GIF terkirim.');
  const row = el('messages').children.at(-1);
  const image = row.children[1].children.find(child => child.tagName === 'img');
  const credit = row.children[1].children.find(child => child.tagName === 'a');
  assert.match(image.src, /^\/gifs\/[a-f0-9]{64}\.gif$/);
  assert.equal(credit.textContent, 'koleksi lokal');
  assert.equal(el('game-pane').hidden, false);
});

test('GIF picker handles empty search and unavailable images; close preserves the draft', async t => {
  const { elements, settle } = await browserHarness(t);
  const el = id => elements.get(id);
  el('message').value = 'tetap di sini';
  await el('gif-attach').fire('click'); await settle();
  const button = el('gif-grid').children[0];
  await button.children[0].fire('error');
  assert.equal(button.disabled, true);
  assert.match(el('gif-status').textContent, /lokal/);
  el('gif-search').value = 'reaction-that-is-not-in-the-collection';
  await el('gif-search').fire('input');
  assert.equal(el('gif-grid').children.length, 0);
  assert.match(el('gif-status').textContent, /belum ada di koleksi/);
  await el('gif-close').fire('click');
  assert.equal(el('gif-picker').hidden, true);
  assert.equal(el('message').value, 'tetap di sini');
});
