import { randomInt, randomUUID } from 'node:crypto';

const PAIRS = [
  ['kopi', 'teh'], ['pantai', 'kolam'], ['kucing', 'harimau'], ['sepeda', 'motor'],
  ['bakso', 'soto'], ['hujan', 'salju'], ['gitar', 'ukulele'], ['hotel', 'apartemen'],
  ['bulan', 'matahari'], ['sandal', 'sepatu'], ['nasi', 'bubur'], ['kapal', 'perahu'],
  ['jeruk', 'lemon'], ['bioskop', 'teater'], ['pensil', 'pulpen'], ['sungai', 'danau'],
];
const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };
const roleName = role => ({ villager: 'Villager', undercover: 'Undercover', mrwhite: 'Mr. White' })[role];
const normalize = word => word.normalize('NFKC').toLocaleLowerCase('id-ID').trim().replace(/\s+/g, ' ');
const shuffle = list => {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) { const j = randomInt(i + 1); [result[i], result[j]] = [result[j], result[i]]; }
  return result;
};

// Private state stays in this module. Only view(viewerId) may cross the network.
export class UndercoverGame {
  constructor({ onEvent = () => {} } = {}) {
    this.log = onEvent;
    this.players = [];
    this.hostId = null;
    this.reset();
  }
  reset() {
    this.id = randomUUID();
    this.phase = 'lobby';
    this.round = 0;
    this.players = this.players.filter(p => p.present).map(p => ({ id: p.id, nickname: p.nickname, present: true, alive: true }));
    if (!this.players.some(p => p.id === this.hostId)) this.hostId = this.players[0]?.id ?? null;
    this.clues = [];
    this.votes = new Map();
    this.turns = [];
    this.turnIndex = 0;
    this.whiteId = null;
    this.result = null;
    this.notice = '';
    this.words = null;
  }
  get alive() { return this.players.filter(p => p.alive); }
  get turnId() { return this.phase === 'clues' ? this.turns[this.turnIndex] ?? null : null; }
  rename(id, nickname) { const p = this.players.find(p => p.id === id); if (p) p.nickname = nickname; }
  add(id, nickname) {
    if (this.phase !== 'lobby') fail('Game sudah berjalan. Tunggu host membuka lobi berikutnya.');
    if (this.players.some(p => p.id === id)) fail('Kamu sudah bergabung.');
    if (this.players.length >= 12) fail('Maksimum 12 pemain.');
    this.players.push({ id, nickname, present: true, alive: true });
    this.hostId ??= id;
    this.log(`${nickname} bergabung ke game (${this.players.length}/12 pemain).`);
  }
  remove(id) {
    const player = this.players.find(p => p.id === id);
    if (!player || !player.present) return;
    const wasAlive = player.alive;
    const wasHost = this.hostId === id;
    player.present = false;
    if (this.hostId === id) this.hostId = this.players.find(p => p.present)?.id ?? null;
    if (wasHost && this.hostId) this.log(`${this.players.find(p => p.id === this.hostId).nickname} menjadi host baru.`);
    if (this.phase === 'lobby') {
      this.players = this.players.filter(p => p.id !== id);
      this.log(`${player.nickname} keluar dari lobi game.`);
    }
    else if (this.phase !== 'finished') {
      player.alive = false;
      if (this.whiteId === id) this.whiteId = null;
      this.votes.delete(id);
      // Votes for a departed player are discarded; affected voters may choose again.
      for (const [voter, target] of this.votes) if (target === id) this.votes.delete(voter);
      this.notice = `${player.nickname} keluar dan gugur dari game.`;
      this.log(wasAlive ? `${player.nickname} keluar dan gugur sebagai ${roleName(player.role)}.` : `${player.nickname} keluar dari game.`);
      if (this.phase === 'white-guess' && this.whiteId) return;
      if (!this.checkWinner()) {
        if (this.phase === 'white-guess' && !this.whiteId) this.nextRound();
        else if (this.phase === 'clues') this.advanceTurn();
        else if (this.phase === 'voting') this.resolveVotes();
      }
    }
    if (!this.players.some(p => p.present)) this.reset();
  }
  start() {
    if (this.phase !== 'lobby') fail('Game sudah dimulai.');
    if (this.players.length < 4) fail('Butuh minimal 4 pemain.');
    const pair = PAIRS[randomInt(PAIRS.length)];
    this.words = randomInt(2) ? [...pair] : [...pair].reverse();
    const roles = shuffle(['undercover', 'mrwhite', ...Array(this.players.length - 2).fill('villager')]);
    this.players.forEach((p, i) => { p.role = roles[i]; p.word = p.role === 'mrwhite' ? null : this.words[p.role === 'undercover' ? 1 : 0]; });
    this.log(`Game dimulai dengan ${this.players.length} pemain. Kata rahasia sudah dibagikan.`);
    this.nextRound();
  }
  nextRound() {
    this.round++;
    this.phase = 'clues';
    this.whiteId = null;
    this.votes.clear();
    const order = shuffle(this.alive);
    // Mr. White gets at least one other player's clue before their first turn.
    if (order[0]?.role === 'mrwhite') [order[0], order[1]] = [order[1], order[0]];
    this.turns = order.map(p => p.id);
    this.turnIndex = 0;
    this.log(`Ronde ${this.round} dimulai. Giliran ${order[0].nickname} memberi petunjuk.`);
  }
  advanceTurn() {
    while (this.turnIndex < this.turns.length && !this.alive.some(p => p.id === this.turns[this.turnIndex])) this.turnIndex++;
    if (this.turnIndex >= this.turns.length) {
      this.phase = 'voting'; this.votes.clear();
      this.log(`Petunjuk ronde ${this.round} selesai. Diskusikan di chat, lalu vote pemain yang dicurigai.`);
    }
  }
  clue(id, text) {
    if (this.phase !== 'clues' || this.turnId !== id) fail('Belum giliran kamu memberi petunjuk.');
    if (typeof text !== 'string' || !text.trim() || text.trim().length > 100) fail('Petunjuk harus berisi 1–100 karakter.');
    const clean = text.trim();
    // Same generic error for either secret: never turn validation into a word oracle.
    // We deliberately trust players not to say their word, instead of comparing secrets here.
    this.clues.push({ round: this.round, playerId: id, nickname: this.players.find(p => p.id === id).nickname, text: clean });
    this.log(`Ronde ${this.round} — ${this.players.find(p => p.id === id).nickname} memberi petunjuk: “${clean}”`);
    this.clues = this.clues.slice(-240);
    this.turnIndex++;
    this.advanceTurn();
  }
  vote(id, targetId) {
    if (this.phase !== 'voting') fail('Voting belum dibuka.');
    if (!this.alive.some(p => p.id === id)) fail('Hanya pemain aktif yang boleh voting.');
    if (id === targetId || !this.alive.some(p => p.id === targetId)) fail('Pilih pemain aktif lain.');
    if (this.votes.has(id)) fail('Suaramu sudah dicatat.');
    this.votes.set(id, targetId);
    this.resolveVotes();
  }
  resolveVotes() {
    if (this.phase !== 'voting' || this.votes.size < this.alive.length) return;
    const tally = new Map();
    for (const target of this.votes.values()) tally.set(target, (tally.get(target) ?? 0) + 1);
    const max = Math.max(...tally.values());
    const winners = [...tally].filter(([, count]) => count === max);
    this.log(`Hasil voting ronde ${this.round}: ${[...tally].sort((a, b) => b[1] - a[1]).map(([id, count]) => `${this.players.find(p => p.id === id).nickname} ${count} suara`).join('; ')}.`);
    if (winners.length !== 1) {
      this.notice = 'Voting seri. Tidak ada yang gugur; lanjut petunjuk ronde berikutnya.';
      this.log(this.notice);
      this.nextRound(); return;
    }
    const player = this.players.find(p => p.id === winners[0][0]);
    player.alive = false;
    this.notice = `${player.nickname} tereliminasi sebagai ${player.role === 'mrwhite' ? 'Mr. White' : player.role === 'undercover' ? 'Undercover' : 'Villager'}.`;
    this.log(this.notice);
    if (player.role === 'mrwhite') {
      this.whiteId = player.id; this.phase = 'white-guess';
      this.log(`${player.nickname} adalah Mr. White. Dia punya satu kesempatan menebak kata Villager; tunggu tebakan terakhirnya.`);
      return;
    }
    if (!this.checkWinner()) this.nextRound();
  }
  guess(id, text) {
    if (this.phase !== 'white-guess' || this.whiteId !== id) fail('Hanya Mr. White yang tereliminasi boleh menebak.');
    if (typeof text !== 'string' || !text.trim() || text.length > 50) fail('Isi tebakan 1–50 karakter.');
    if (normalize(text) === normalize(this.words[0])) {
      this.log(`${this.players.find(p => p.id === id).nickname} (Mr. White) berhasil menebak kata Villager.`);
      this.finish('mrwhite', 'Mr. White berhasil menebak kata Villager!');
    } else {
      this.notice = 'Tebakan Mr. White salah. Permainan berlanjut.';
      this.log(`Tebakan ${this.players.find(p => p.id === id).nickname} (Mr. White) salah.`);
      this.whiteId = null;
      if (!this.checkWinner()) this.nextRound();
    }
  }
  checkWinner() {
    if (!this.alive.some(p => p.role !== 'villager')) { this.finish('villager', 'Semua penyusup sudah tereliminasi. Villager menang!'); return true; }
    if (this.alive.length <= 2) { this.finish('penyusup', 'Penyusup bertahan hingga dua pemain terakhir!'); return true; }
    return false;
  }
  finish(winner, reason) {
    this.phase = 'finished'; this.result = { winner, reason };
    this.log(`Game selesai. ${reason}`);
    this.log(`Peran terungkap: ${this.players.map(p => `${p.nickname} — ${roleName(p.role)}`).join('; ')}.\nKata Villager: ${this.words[0]}. Kata Undercover: ${this.words[1]}. Mr. White tidak mendapat kata.`);
  }
  action(id, nickname, data, isOnline) {
    if (!data || data.gameId !== this.id || data.phase !== this.phase || data.round !== this.round) fail('Game sudah berubah. Lihat keadaan terbaru lalu coba lagi.');
    if (data.action === 'join') return this.add(id, nickname);
    if (data.action === 'leave') return this.remove(id);
    if (data.action === 'start' || data.action === 'reset' || data.action === 'skip') {
      if (id !== this.hostId) fail('Hanya host yang boleh melakukan ini.');
      if (data.action === 'reset') {
        const cancelled = !['lobby', 'finished'].includes(this.phase);
        this.reset();
        this.log(cancelled ? `${nickname} membatalkan game dan membuka lobi baru.` : `${nickname} membuka lobi untuk main lagi.`);
        return;
      }
      if (data.action === 'start') {
        if (this.players.some(p => !isOnline(p.id))) fail('Tunggu semua pemain terhubung, atau minta pemain offline keluar.');
        return this.start();
      }
      const target = this.phase === 'clues' ? this.turnId : this.phase === 'white-guess' ? this.whiteId : null;
      if (!target || isOnline(target)) fail('Hanya giliran pemain offline yang bisa dilewati.');
      this.remove(target);
      return;
    }
    if (data.action === 'clue') return this.clue(id, data.text);
    if (data.action === 'vote') return this.vote(id, data.targetId);
    if (data.action === 'guess') return this.guess(id, data.text);
    fail('Aksi game tidak dikenal.');
  }
  view(viewerId, isOnline = () => true) {
    const me = this.players.find(p => p.id === viewerId && p.present);
    return {
      id: this.id, phase: this.phase, round: this.round, hostId: this.hostId,
      turnId: this.turnId, whiteId: this.whiteId, notice: this.notice, result: this.result,
      players: this.players.map(p => ({ id: p.id, nickname: p.nickname, alive: p.alive, present: p.present, online: isOnline(p.id), role: this.phase === 'finished' || !p.alive ? p.role ?? null : null, ...(this.phase === 'finished' ? { word: p.word } : {}) })),
      clues: this.clues, voteCount: this.votes.size,
      me: me ? { id: me.id, alive: me.alive, word: me.word ?? null, isWhite: me.role === 'mrwhite', voted: this.votes.has(viewerId) } : null,
      ...(this.phase === 'finished' ? { words: { villager: this.words?.[0], undercover: this.words?.[1] } } : {}),
    };
  }
}
