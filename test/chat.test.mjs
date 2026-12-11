import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChatServer } from '../server.mjs';
import { request, cookieOf } from './http-helper.mjs';

test('two users chat through SSE; nicknames, rate limit, session and logout are enforced', async t => {
  const server = createChatServer();
  const streams = [];
  t.after(() => { for (const stream of streams) stream.end(); server.emit('close'); });
  const alice = await request(server, '/api/join', { method: 'POST', data: { nickname: 'alice' } });
  assert.equal(alice.statusCode, 200);
  assert.match(alice.headers['set-cookie'], /HttpOnly; SameSite=Strict/);
  const aCookie = cookieOf(alice);
  const taken = await request(server, '/api/join', { method: 'POST', data: { nickname: 'ALICE' } });
  assert.equal(taken.statusCode, 409);
  const bob = await request(server, '/api/join', { method: 'POST', data: { nickname: 'bob' } });
  const bCookie = cookieOf(bob);
  const aStream = await request(server, '/api/events', { cookie: aCookie }); streams.push(aStream);
  const bStream = await request(server, '/api/events', { cookie: bCookie }); streams.push(bStream);
  assert.deepEqual(bStream.events('users').at(-1), [{ nickname: 'alice' }, { nickname: 'bob' }]);
  const sent = await request(server, '/api/message', { method: 'POST', cookie: aCookie, data: { text: 'Halo Bob! <script>alert(1)</script>' } });
  assert.equal(sent.statusCode, 201);
  assert.equal(aStream.events('message').at(-1).text, 'Halo Bob! <script>alert(1)</script>');
  assert.equal(bStream.events('message').at(-1).nickname, 'alice');
  assert.equal((await request(server, '/api/message', { method: 'POST', cookie: aCookie, data: { text: 'spam' } })).statusCode, 429);
  const reconnect = await request(server, '/api/events', { cookie: bCookie }); streams.push(reconnect);
  assert.equal(reconnect.events('ready')[0].messages.length, 1);
  assert.equal(reconnect.events('users').at(-1).length, 2, 'two Bob tabs count as one person');
  assert.equal((await request(server, '/api/session', { cookie: bCookie })).json().connections, 2);
  for (let i = 0; i < 3; i++) streams.push(await request(server, '/api/events', { cookie: bCookie }));
  assert.equal((await request(server, '/api/events', { cookie: bCookie })).statusCode, 429);
  const rename = await request(server, '/api/join', { method: 'POST', cookie: bCookie, data: { nickname: 'bobby' } });
  assert.equal(rename.statusCode, 200);
  assert.equal(bStream.events('identity').at(-1).nickname, 'bobby');
  assert.equal((await request(server, '/api/session', { cookie: bCookie })).json().nickname, 'bobby');
  await request(server, '/api/leave', { method: 'POST', cookie: bCookie, data: {} });
  assert.equal(aStream.events('users').at(-1).length, 1);
  assert.equal(bStream.events('signedout').length, 1);
  assert.equal((await request(server, '/api/message', { method: 'POST', cookie: bCookie, data: { text: 'expired' } })).statusCode, 401);
  assert.equal((await request(server, '/api/join', { method: 'POST', data: { nickname: 'bobby' } })).statusCode, 200);
});

test('invalid requests, cross-origin writes, anonymous actions and private paths are rejected', async t => {
  const server = createChatServer();
  t.after(() => server.emit('close'));
  for (const remoteAddress of ['8.8.8.8', '172.32.0.1', '2001:db8::1']) assert.equal((await request(server, '/', { remoteAddress })).statusCode, 403);
  for (const remoteAddress of ['127.0.0.1', '10.0.0.2', '172.16.0.2', '::ffff:192.168.0.2', '::1', 'fd12::1']) assert.equal((await request(server, '/api/session', { remoteAddress })).statusCode, 200);
  for (const nickname of ['', 'a', '<bad>', 'with space', 'a'.repeat(21)]) {
    assert.equal((await request(server, '/api/join', { method: 'POST', data: { nickname } })).statusCode, 400);
  }
  assert.equal((await request(server, '/api/join', { method: 'POST', data: { nickname: 'good' }, origin: 'http://evil.example' })).statusCode, 403);
  assert.equal((await request(server, '/api/join', { method: 'POST', raw: '{broken' })).statusCode, 400);
  assert.equal((await request(server, '/api/join', { method: 'POST', raw: 'x'.repeat(5000) })).statusCode, 413);
  assert.equal((await request(server, '/api/message', { method: 'POST', data: { text: 'no session' } })).statusCode, 401);
  assert.equal((await request(server, '/api/events')).statusCode, 401);
  assert.equal((await request(server, '/server.mjs')).statusCode, 404);
  assert.equal((await request(server, '/api/session')).json().nickname, null);
  const user = await request(server, '/api/join', { method: 'POST', data: { nickname: 'good' }, origin: 'http://192.168.0.1:3000' });
  const cookie = cookieOf(user);
  for (const text of ['', ' ', 'a'.repeat(1001)]) {
    assert.equal((await request(server, '/api/message', { method: 'POST', cookie, data: { text } })).statusCode, 400);
  }
});

test('configured HTTPS tunnel supports login, SSE, messages and logout while rejecting other origins', async t => {
  const origin = 'https://sidequest.ngrok-free.app';
  const proxy = { origin, host: 'sidequest.ngrok-free.app', remoteAddress: '127.0.0.1' };
  const server = createChatServer({ publicOrigin: `${origin}/` });
  const streams = [];
  t.after(() => { for (const stream of streams) stream.end(); server.emit('close'); });
  const joined = await request(server, '/api/join', { ...proxy, method: 'POST', data: { nickname: 'tunnel' } });
  assert.equal(joined.statusCode, 200);
  assert.match(joined.headers['set-cookie'], /; Secure/);
  const cookie = cookieOf(joined);
  const stream = await request(server, '/api/events', { ...proxy, cookie });
  streams.push(stream);
  assert.equal(stream.statusCode, 200);
  const sent = await request(server, '/api/message', { ...proxy, cookie, method: 'POST', data: { text: 'via HTTPS' } });
  assert.equal(sent.statusCode, 201);
  assert.equal(stream.events('message').at(-1).text, 'via HTTPS');
  for (const rejected of ['https://other.ngrok-free.app', `${origin}.evil.example`, 'null']) {
    assert.equal((await request(server, '/api/join', { ...proxy, origin: rejected, method: 'POST', data: { nickname: 'bad' } })).statusCode, 403);
  }
  // Proxies can preserve or rewrite Host; the configured public origin works with both.
  const rewritten = await request(server, '/api/join', { origin, remoteAddress: '::1', method: 'POST', data: { nickname: 'rewritten' } });
  assert.equal(rewritten.statusCode, 200);
  const local = await request(server, '/api/join', { origin: 'http://192.168.0.1:3000', method: 'POST', data: { nickname: 'local' } });
  assert.equal(local.statusCode, 200);
  assert.doesNotMatch(local.headers['set-cookie'], /; Secure/);
  const left = await request(server, '/api/leave', { ...proxy, cookie, method: 'POST', data: {} });
  assert.equal(left.statusCode, 200);
  assert.match(left.headers['set-cookie'], /Max-Age=0; Secure/);
  assert.equal((await request(server, '/api/session', { ...proxy, cookie })).json().nickname, null);
});

test('public origin must be explicitly configured and contain only an HTTP origin', async t => {
  const server = createChatServer();
  t.after(() => server.emit('close'));
  assert.equal((await request(server, '/api/join', { origin: 'https://sidequest.ngrok-free.app', host: 'sidequest.ngrok-free.app', method: 'POST', data: { nickname: 'good' } })).statusCode, 403);
  for (const publicOrigin of ['invalid', 'null', 'ftp://example.com', 'https://user:pass@example.com', 'https://example.com/chat', 'https://example.com?x=1', 'https://example.com#chat']) {
    assert.throws(() => createChatServer({ publicOrigin }), /PUBLIC_ORIGIN/);
  }
});

test('real UI assets are served with CSP and without external dependencies', async t => {
  const server = createChatServer();
  t.after(() => server.emit('close'));
  for (const path of ['/', '/style.css', '/app.js', '/favicon.svg']) {
    const res = await request(server, path);
    assert.equal(res.statusCode, 200);
    assert.ok(res.data.length > 0);
    assert.match(res.headers['content-security-policy'], /script-src 'self'/);
  }
});
