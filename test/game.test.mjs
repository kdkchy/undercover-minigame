import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UndercoverGame } from '../game.mjs';
import { createChatServer } from '../server.mjs';
import { request, cookieOf } from './http-helper.mjs';

function setup(count = 5) {
  const game = new UndercoverGame();
  for (let i = 0; i < count; i++) game.add(`p${i}`, `player${i}`);
  return game;
}
function action(game, id, name, extra = {}, online = () => true) {
  return game.action(id, id, { action: name, gameId: game.id, round: game.round, phase: game.phase, ...extra }, online);
}
function clues(game) {
  while (game.phase === 'clues') action(game, game.turnId, 'clue', { text: 'petunjuk tanpa membocorkan kata' });
  assert.equal(game.phase, 'voting');
}
function eliminate(game, target) {
  clues(game);
  const alive = [...game.alive];
  for (const player of alive) action(game, player.id, 'vote', { targetId: player.id === target.id ? alive.find(p => p.id !== player.id).id : target.id });
}

test('role counts, private words, hidden allegiance, and a fair first turn for 4–12 players', () => {
  for (const count of [4, 5, 8, 12]) {
    const game = setup(count);
    action(game, game.hostId, 'start');
    assert.equal(game.players.filter(p => p.role === 'undercover').length, 1);
    assert.equal(game.players.filter(p => p.role === 'mrwhite').length, 1);
    assert.equal(game.players.filter(p => p.role === 'villager').length, count - 2);
    assert.notEqual(game.players.find(p => p.id === game.turnId).role, 'mrwhite');
    for (const p of game.players) {
      const view = game.view(p.id);
      assert.ok(view.players.every(p => p.role === null && !('word' in p)));
      assert.equal(view.me.word, p.word);
      assert.equal(view.me.isWhite, p.role === 'mrwhite');
      assert.ok(!('role' in view.me));
      assert.ok(!('words' in view));
      if (p.role === 'mrwhite') assert.equal(view.me.word, null);
    }
    const spectator = game.view('outsider');
    assert.equal(spectator.me, null);
    assert.ok(!JSON.stringify(spectator).includes(game.words[0]));
    assert.ok(!JSON.stringify(spectator).includes(game.words[1]));
  }
});

test('enforces host, minimum players, turn, votes, roster cap and stale actions', () => {
  const small = setup(3);
  assert.throws(() => action(small, small.hostId, 'start'), /minimal 4/);
  const full = setup(12);
  assert.throws(() => full.add('extra', 'extra'), /Maksimum 12/);
  const game = setup();
  assert.throws(() => action(game, 'outsider', 'start'), /Hanya host/);
  assert.throws(() => game.add('p0', 'duplicate'), /sudah bergabung/);
  assert.throws(() => action(game, game.hostId, 'start', {}, id => id !== 'p1'), /semua pemain/);
  action(game, game.hostId, 'start');
  assert.throws(() => action(game, 'outsider', 'clue', { text: 'bukan giliran' }), /Belum giliran/);
  assert.throws(() => action(game, game.turnId, 'clue', { text: '' }), /1–100/);
  assert.throws(() => action(game, game.turnId, 'vote', { targetId: 'p1' }), /belum dibuka/);
  assert.throws(() => game.add('outsider', 'late'), /sudah berjalan/);
  clues(game);
  assert.throws(() => action(game, 'outsider', 'vote', { targetId: 'p1' }), /pemain aktif/);
  assert.throws(() => action(game, 'p0', 'vote', { targetId: 'p0' }), /pemain aktif lain/);
  action(game, 'p0', 'vote', { targetId: 'p1' });
  assert.throws(() => action(game, 'p0', 'vote', { targetId: 'p2' }), /sudah dicatat/);
  assert.equal(game.view('p0').me.voted, true);
  assert.equal(game.view('p1').me.voted, false);
  assert.ok(!('votes' in game.view('p1')), 'other players cannot see vote targets');
  const old = { action: 'join', gameId: game.id, round: game.round, phase: game.phase };
  action(game, game.hostId, 'reset');
  assert.throws(() => game.action('outsider', 'outsider', old, () => true), /sudah berubah/);
  assert.ok(game.players.every(p => p.alive && !p.word && !p.role));
});

test('ties advance to a new round without elimination', () => {
  const game = setup(4);
  game.start(); clues(game);
  const players = [...game.alive];
  players.forEach((p, i) => game.vote(p.id, players[(i + 1) % players.length].id));
  assert.equal(game.phase, 'clues');
  assert.equal(game.round, 2);
  assert.equal(game.alive.length, 4);
  assert.equal(game.votes.size, 0);
  assert.match(game.notice, /seri/);
});

test('Mr. White may win by one normalized final guess, no one else can guess', () => {
  const game = setup(); game.start();
  const white = game.players.find(p => p.role === 'mrwhite');
  eliminate(game, white);
  assert.equal(game.phase, 'white-guess');
  assert.equal(game.view(white.id).me.alive, false);
  assert.ok(!('words' in game.view(white.id)));
  assert.throws(() => game.guess(game.alive[0].id, game.words[0]), /Hanya Mr. White/);
  game.guess(white.id, `  ${game.words[0].toUpperCase()}  `);
  assert.equal(game.result.winner, 'mrwhite');
  assert.equal(game.phase, 'finished');
  assert.ok(game.view('outsider').players.every(p => p.role));
  assert.equal(game.view('outsider').words.villager, game.words[0]);
  assert.throws(() => game.guess(white.id, game.words[0]), /Hanya Mr. White/);
});

test('Villagers win after Undercover elimination and a failed Mr. White guess', () => {
  const game = setup(4); game.start();
  eliminate(game, game.players.find(p => p.role === 'undercover'));
  assert.equal(game.phase, 'clues');
  const white = game.players.find(p => p.role === 'mrwhite');
  eliminate(game, white);
  assert.equal(game.phase, 'white-guess', 'White gets a chance before the Villager win');
  game.guess(white.id, 'pasti-bukan-katanya');
  assert.equal(game.result.winner, 'villager');
});

test('a failed Mr. White guess can continue the game; adversaries win at two remaining', () => {
  const game = setup(5); game.start();
  const white = game.players.find(p => p.role === 'mrwhite');
  eliminate(game, white); game.guess(white.id, 'salah');
  assert.equal(game.phase, 'clues');
  while (game.phase !== 'finished') eliminate(game, game.alive.find(p => p.role === 'villager'));
  assert.equal(game.result.winner, 'penyusup');
  assert.equal(game.alive.length, 2);
});

test('disconnect forfeits and host transfer cannot block turns or a pending White guess', () => {
  const game = setup(6);
  const oldHost = game.hostId;
  game.remove(oldHost);
  assert.notEqual(game.hostId, oldHost);
  assert.equal(game.players.length, 5);
  game.start();
  const turn = game.turnId;
  assert.throws(() => action(game, game.hostId, 'skip'), /offline/);
  action(game, game.hostId, 'skip', {}, id => id !== turn);
  assert.equal(game.players.find(p => p.id === turn).alive, false);
  assert.notEqual(game.turnId, turn);
  const white = game.players.find(p => p.role === 'mrwhite');
  eliminate(game, white);
  assert.equal(game.phase, 'white-guess');
  game.remove(game.alive.find(p => p.role === 'villager').id);
  assert.equal(game.phase, 'white-guess', 'another departure cannot steal White’s last guess');
  game.remove(white.id);
  assert.notEqual(game.phase, 'white-guess');
  for (const p of [...game.players]) game.remove(p.id);
  assert.equal(game.phase, 'lobby');
  assert.equal(game.players.length, 0);
  assert.equal(game.hostId, null);
});

test('HTTP game flow uses private SSE snapshots, host permissions and the same seat across tabs', async t => {
  const server = createChatServer();
  const streams = [];
  t.after(() => { for (const s of streams) s.end(); server.emit('close'); });
  const users = [];
  for (let i = 0; i < 5; i++) {
    const result = await request(server, '/api/join', { method: 'POST', data: { nickname: `user${i}` } });
    const cookie = cookieOf(result);
    const stream = await request(server, '/api/events', { cookie }); streams.push(stream);
    users.push({ cookie, stream });
  }
  const snapshot = user => request(server, '/api/game', { cookie: user.cookie });
  const perform = async (user, action, extra = {}) => {
    const state = (await snapshot(user)).json();
    return request(server, '/api/game', { method: 'POST', cookie: user.cookie, data: { action, gameId: state.id, round: state.round, phase: state.phase, ...extra } });
  };
  assert.equal((await request(server, '/api/game')).statusCode, 401);
  for (const user of users.slice(0, 4)) assert.equal((await perform(user, 'join')).statusCode, 200);
  assert.equal((await perform(users[1], 'start')).statusCode, 400);
  assert.equal((await perform(users[0], 'start')).statusCode, 200);
  assert.equal((await perform(users[4], 'join')).statusCode, 400);
  for (const user of users) {
    const view = (await snapshot(user)).json();
    const streamed = user.stream.events('game').at(-1);
    assert.deepEqual(streamed, view);
    assert.ok(view.players.every(p => p.role === null && !('word' in p)));
    assert.ok(!('words' in view));
    assert.ok(!JSON.stringify(view).includes('sidequest_session'));
  }
  const extraTab = await request(server, '/api/events', { cookie: users[0].cookie }); streams.push(extraTab);
  assert.equal(extraTab.events('game').at(-1).me.id, users[0].stream.events('game').at(-1).me.id);
  assert.equal(extraTab.events('game').at(-1).players.length, 4);
  const before = (await snapshot(users[0])).json();
  const owner = users.find(u => u.stream.events('game').at(-1).me?.id === before.turnId);
  assert.equal((await perform(owner, 'clue', { text: '<b>petunjuk</b>' })).statusCode, 200);
  assert.equal((await snapshot(users[4])).json().clues.at(-1).text, '<b>petunjuk</b>');
  users[0].stream.end(); extraTab.end();
  const resumed = await request(server, '/api/events', { cookie: users[0].cookie }); streams.push(resumed);
  assert.equal(resumed.events('game').at(-1).me.id, before.me.id);
  assert.equal(resumed.events('game').at(-1).me.word, before.me.word);
  await request(server, '/api/leave', { method: 'POST', cookie: users[0].cookie, data: {} });
  const after = (await snapshot(users[1])).json();
  assert.notEqual(after.hostId, before.hostId);
  assert.equal(after.players.find(p => p.id === before.me.id).alive, false);
  assert.equal((await request(server, '/game.mjs')).statusCode, 404);
});
