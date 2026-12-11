import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChatServer } from '../server.mjs';
import { loadGifCatalog, searchGifs, inspectGif } from '../gif.mjs';
import { gifFixture, animatedGif } from './gif-fixture.mjs';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { request, cookieOf } from './http-helper.mjs';

test('100 verified local GIF entries support Indonesian/English search without external URLs', t => {
  const { directory } = gifFixture(t);
  const GIFS = loadGifCatalog(directory);
  assert.equal(GIFS.length, 100);
  assert.equal(new Set(GIFS.map(gif => gif.id)).size, GIFS.length);
  assert.ok(searchGifs('ketawa', GIFS).some(gif => gif.title === 'Ketawa'));
  assert.ok(searchGifs('  LAUGH  ', GIFS).some(gif => gif.title === 'Ketawa'));
  assert.ok(searchGifs('curiga', GIFS).length);
  assert.deepEqual(searchGifs('definitely-no-such-reaction', GIFS), []);
  assert.equal(searchGifs('', GIFS).length, GIFS.length);
  for (const gif of GIFS) {
    assert.equal(gif.url, `/gifs/${gif.id}.gif`);
    assert.equal(gif.source, '/gif-credits');
  }
});

test('picking a catalog GIF shares the same public reaction to peers and reconnect history', async t => {
  const { directory, items } = gifFixture(t);
  const server = createChatServer({ gifDirectory: directory });
  const streams = [];
  t.after(() => { for (const s of streams) s.end(); server.emit('close'); });
  const users = [];
  for (const nickname of ['alice', 'bob']) {
    const login = await request(server, '/api/join', { method: 'POST', data: { nickname } });
    const cookie = cookieOf(login);
    const stream = await request(server, '/api/events', { cookie }); streams.push(stream);
    users.push({ cookie, stream });
  }
  const results = await request(server, '/api/gifs?q=ketawa', { cookie: users[0].cookie });
  assert.equal(results.statusCode, 200);
  const gif = results.json().items[0];
  const sent = await request(server, '/api/gif', { method: 'POST', cookie: users[0].cookie, data: { id: gif.id } });
  assert.equal(sent.statusCode, 201, sent.data);
  const message = users[0].stream.events('message').at(-1);
  assert.deepEqual(message, users[1].stream.events('message').at(-1));
  assert.equal(message.nickname, 'alice');
  assert.equal(message.gif.url, gif.url);
  assert.equal(message.gif.source, gif.source);
  const replay = await request(server, '/api/events', { cookie: users[1].cookie }); streams.push(replay);
  assert.deepEqual(replay.events('ready')[0].messages.at(-1), message);
  assert.equal((await request(server, '/api/gif', { method: 'POST', cookie: users[0].cookie, data: { id: gif.id } })).statusCode, 429);
  const fetched = await request(server, gif.url, { cookie: users[1].cookie });
  assert.equal(fetched.statusCode, 200);
  assert.equal(fetched.headers['content-type'], 'image/gif');
  assert.deepEqual(inspectGif(fetched.binary), { width: 1, height: 1, frames: 2 });
  assert.equal((await request(server, gif.url)).statusCode, 401);
  const html = await request(server, '/');
  assert.ok(!html.headers['content-security-policy'].includes('giphy'));
  assert.ok(!html.data.includes('https://giphy.com'));
  assert.ok(!html.data.includes('type="file"'), 'upload UI is removed');
});

test('GIF endpoints reject anonymous access, foreign origins, uploads and arbitrary external links', async t => {
  const { directory, items } = gifFixture(t);
  const server = createChatServer({ gifDirectory: directory }); t.after(() => server.emit('close'));
  const login = await request(server, '/api/join', { method: 'POST', data: { nickname: 'tester' } });
  const cookie = cookieOf(login);
  const send = options => request(server, '/api/gif', { method: 'POST', cookie, data: { id: items[0].id }, ...options });
  assert.equal((await request(server, '/api/gifs')).statusCode, 401);
  assert.equal((await send({ cookie: undefined })).statusCode, 401);
  assert.equal((await send({ origin: 'http://evil.example' })).statusCode, 403);
  assert.equal((await send({ data: { id: 'https://evil.example/image.gif' } })).statusCode, 400);
  assert.equal((await send({ data: { url: 'http://127.0.0.1/private' } })).statusCode, 400);
  assert.equal((await request(server, '/api/gif', { method: 'POST', cookie, contentType: 'image/gif', raw: 'GIF89a' })).statusCode, 415);
  assert.equal((await request(server, '/media/01234567890123456789012345678901.gif', { cookie })).statusCode, 404);
  const empty = await request(server, '/api/gifs?q=unlisted-reaction', { cookie });
  assert.deepEqual(empty.json().items, []);
});

test('a newly downloaded catalog becomes available without restarting chat or losing the session', async t => {
  const { directory } = gifFixture(t, 3);
  const catalogPath = join(directory, 'catalog.json');
  const contents = readFileSync(catalogPath);
  unlinkSync(catalogPath);
  const server = createChatServer({ gifDirectory: directory });
  const login = await request(server, '/api/join', { method: 'POST', data: { nickname: 'waiting' } });
  const cookie = cookieOf(login);
  const stream = await request(server, '/api/events', { cookie });
  t.after(() => { stream.end(); server.emit('close'); });
  assert.equal((await request(server, '/api/gifs', { cookie })).json().available, 0);
  writeFileSync(catalogPath, contents);
  server.refreshGifs();
  assert.equal(stream.events('gifs-ready').at(-1).available, 3);
  assert.equal((await request(server, '/api/gifs', { cookie })).json().items.length, 3);
  assert.equal((await request(server, '/api/session', { cookie })).json().nickname, 'waiting');
});
