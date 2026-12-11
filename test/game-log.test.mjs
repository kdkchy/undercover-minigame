import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChatServer } from '../server.mjs';
import { UndercoverGame } from '../game.mjs';
import { request, cookieOf } from './http-helper.mjs';

test('all viewers receive durable game logs without revealing votes or words early', async t => {
  const server = createChatServer();
  const streams = [];
  t.after(() => { for (const s of streams) s.end(); server.emit('close'); });
  const users = [];
  for (let i = 0; i < 5; i++) {
    const login = await request(server, '/api/join', { method: 'POST', data: { nickname: `user${i}` } });
    const cookie = cookieOf(login);
    const stream = await request(server, '/api/events', { cookie }); streams.push(stream);
    users.push({ cookie, stream });
  }
  const snapshot = async user => (await request(server, '/api/game', { cookie: user.cookie })).json();
  const perform = async (user, action, extra = {}) => {
    const state = await snapshot(user);
    const result = await request(server, '/api/game', { method: 'POST', cookie: user.cookie, data: { action, gameId: state.id, phase: state.phase, round: state.round, ...extra } });
    assert.equal(result.statusCode, 200, result.data);
    return result.json();
  };
  const logs = user => user.stream.events('message').filter(m => m.type === 'game-log');
  for (const user of users.slice(0, 4)) await perform(user, 'join');
  await perform(users[0], 'start');
  const states = await Promise.all(users.slice(0, 4).map(snapshot));
  const whiteIndex = states.findIndex(s => s.me.isWhite);
  const white = users[whiteIndex];
  const whiteState = states[whiteIndex];
  const ownWords = states.map(s => s.me.word).filter(Boolean);
  const villagerWord = ownWords.find(word => ownWords.filter(w => w === word).length > 1);
  const undercoverWord = ownWords.find(word => word !== villagerWord);
  let state = await snapshot(users[0]);
  while (state.phase === 'clues') {
    const current = users[states.findIndex(s => s.me.id === state.turnId)];
    state = await perform(current, 'clue', { text: 'Petunjuk singkat' });
  }
  const beforeVoteCount = logs(users[0]).length;
  for (let i = 0; i < 4; i++) {
    const targetId = i === whiteIndex ? states.find(s => s.me.id !== whiteState.me.id).me.id : whiteState.me.id;
    state = await perform(users[i], 'vote', { targetId });
    if (i < 3) assert.equal(logs(users[0]).length, beforeVoteCount, 'no partial vote results or targets are logged');
  }
  assert.equal(state.phase, 'white-guess');
  assert.ok(logs(users[0]).some(m => m.text.includes(`${whiteState.players.find(p => p.id === whiteState.me.id).nickname} 3 suara`)));
  assert.ok(logs(users[0]).some(m => /tereliminasi sebagai Mr\. White/.test(m.text)));
  assert.ok(logs(users[0]).some(m => /satu kesempatan menebak/.test(m.text)));
  for (const word of [villagerWord, undercoverWord]) {
    assert.ok(logs(users[0]).every(m => !new RegExp(`\\b${word}\\b`, 'i').test(m.text)), 'secret words do not appear before game end');
  }
  state = await perform(white, 'guess', { text: villagerWord });
  assert.equal(state.phase, 'finished');
  const shared = logs(users[0]);
  assert.ok(shared.some(m => m.text.startsWith('Game selesai.')));
  const reveal = shared.find(m => m.text.startsWith('Peran terungkap:'));
  const names = { mrwhite: 'Mr. White', undercover: 'Undercover', villager: 'Villager' };
  for (const player of state.players) assert.ok(reveal.text.includes(`${player.nickname} — ${names[player.role]}`));
  assert.ok(reveal.text.includes(villagerWord) && reveal.text.includes(undercoverWord));
  for (const user of users) assert.deepEqual(logs(user), shared, 'spectators and players see identical public logs');
  const reconnected = await request(server, '/api/events', { cookie: users[4].cookie }); streams.push(reconnected);
  assert.deepEqual(reconnected.events('ready')[0].messages.filter(m => m.type === 'game-log'), shared);
  await snapshot(users[0]);
  assert.equal(logs(users[0]).length, shared.length, 'presence and snapshot reads do not duplicate logs');
  const forged = await request(server, '/api/message', { method: 'POST', cookie: users[4].cookie, data: { type: 'game-log', text: 'fake announcement' } });
  assert.equal(forged.statusCode, 201);
  const ordinary = users[0].stream.events('message').at(-1);
  assert.equal(ordinary.nickname, 'user4');
  assert.equal(ordinary.type, undefined, 'players cannot forge official log styling');
});

test('tie, departure and cancelled game are logged without premature full role reveal', () => {
  const messages = [];
  const game = new UndercoverGame({ onEvent: text => messages.push(text) });
  for (let i = 0; i < 5; i++) game.add(`p${i}`, `player${i}`);
  game.start();
  while (game.phase === 'clues') game.clue(game.turnId, 'petunjuk');
  const alive = [...game.alive];
  alive.forEach((p, i) => game.vote(p.id, alive[(i + 1) % alive.length].id));
  assert.ok(messages.some(text => text.includes('Voting seri.')));
  assert.equal(game.round, 2);
  game.remove('p0');
  assert.ok(messages.some(text => /player0 keluar dan gugur sebagai/.test(text)));
  assert.ok(messages.some(text => /menjadi host baru/.test(text)));
  game.action(game.hostId, 'host_baru', { action: 'reset', gameId: game.id, phase: game.phase, round: game.round }, () => true);
  assert.ok(messages.at(-1).includes('membatalkan game'));
  assert.ok(!messages.some(text => text.startsWith('Peran terungkap:')));
});
