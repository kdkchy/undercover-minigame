const $ = id => document.getElementById(id);
let nickname = '';
let source;
let people = [];
let connected = false;
let ids = new Set();
let latestId = 0;
let pending = false;
let gifRequest = 0;
const log = $('log');

function composerState() {
  $('send-button').disabled = !connected || pending;
  $('gif-attach').disabled = !connected || pending;
  $('gif-search').disabled = !connected || pending;
  for (const button of $('gif-grid').querySelectorAll('button')) button.disabled = !connected || pending || !!button.gifFailed;
}
function clearGif() {
  gifRequest++;
  $('gif-picker').hidden = true;
  $('gif-attach').setAttribute('aria-expanded', 'false');
  $('gif-grid').replaceChildren();
  composerState();
}
function isGifUrl(url) { return /^\/gifs\/[a-f0-9]{64}\.gif$/.test(url); }

async function api(path, data) {
  const response = await fetch(path, data === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || 'Permintaan gagal. Coba lagi.'), { status: response.status });
  return result;
}
function status(text, live = false) {
  connected = live;
  $('connection').textContent = text;
  $('status-dot').className = `dot ${live ? 'live' : nickname ? 'offline' : ''}`;
  $('footer-state').textContent = live ? 'terhubung ke ruang bersama' : text;
  composerState();
  window.gameUI?.connection(live);
}
function scrollBottom() { log.scrollTop = log.scrollHeight; $('new-messages').hidden = true; }
function append(element, force = false) {
  const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
  $('messages').append(element);
  while ($('messages').children.length > 300) $('messages').firstChild.remove();
  if (nearBottom || force) scrollBottom();
  else if (!log.hidden) $('new-messages').hidden = false;
}
function system(text) {
  const row = document.createElement('div');
  row.className = 'system-message';
  row.textContent = text;
  append(row);
}
function renderMessage(message, force = false) {
  if (ids.has(message.id)) return;
  if (ids.size > 600) ids = new Set([...ids].slice(-300));
  ids.add(message.id);
  latestId = Math.max(latestId, message.id);
  const row = document.createElement('div');
  const gameEvent = message.type === 'game-log';
  row.className = gameEvent ? 'message game-event' : `message${message.nickname === nickname ? ' self' : ''}`;
  const time = document.createElement('time');
  time.dateTime = new Date(message.time).toISOString();
  time.textContent = new Date(message.time).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const content = document.createElement('div');
  content.className = 'message-body';
  const text = document.createElement(gameEvent ? 'em' : 'span');
  text.textContent = message.text;
  if (gameEvent) content.append(text);
  else {
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = message.nickname;
    content.append(name, text);
    if (message.gif && isGifUrl(message.gif.url)) {
      const image = document.createElement('img');
      image.className = 'chat-gif';
      image.src = message.gif.url;
      image.alt = `${message.gif.title ?? 'GIF'} — dari ${message.nickname}`;
      image.width = message.gif.width;
      image.height = message.gif.height;
      image.loading = 'lazy';
      image.decoding = 'async';
      image.addEventListener('error', () => {
        image.hidden = true;
        const fallback = document.createElement('span');
        fallback.className = 'gif-unavailable';
        fallback.textContent = 'GIF lokal gagal dimuat. Coba refresh atau minta host memeriksa koleksi.';
        content.append(fallback);
      }, { once: true });
      const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
      const previousScroll = log.scrollTop;
      image.addEventListener('load', () => { if (follow && log.scrollTop >= previousScroll) scrollBottom(); }, { once: true });
      const credit = document.createElement('a');
      credit.className = 'gif-source';
      credit.href = '/gif-credits';
      credit.target = '_blank'; credit.rel = 'noopener noreferrer';
      credit.textContent = 'koleksi lokal';
      content.append(image, credit);
    }
  }
  row.append(time, content);
  append(row, force);
}
function renderUsers(users) {
  people = users;
  $('online-count').textContent = `${users.length} online`;
  $('users').replaceChildren();
  for (const user of users) {
    const item = document.createElement('li');
    const dot = document.createElement('span'); dot.className = 'dot live';
    const name = document.createElement('span'); name.textContent = user.nickname;
    item.append(dot, name);
    if (user.nickname === nickname) { const self = document.createElement('em'); self.textContent = '(kamu)'; item.append(self); }
    $('users').append(item);
  }
}
function updateIdentity(value) {
  nickname = value;
  $('input-identity').textContent = `${nickname}@ruang-bersama ~`;
  try { localStorage.setItem('sidequest_nickname', nickname); } catch {}
  renderUsers(people);
}
function enter(value) {
  updateIdentity(value);
  $('welcome').hidden = true;
  $('chat-input').hidden = false;
  $('room-layout').className = 'room-layout playing';
  $('game-pane').hidden = false;
  $('chat-heading').hidden = false;
  source?.close();
  status('menghubungkan…');
  source = new EventSource('/api/events');
  source.addEventListener('ready', event => {
    const data = JSON.parse(event.data);
    const reconnect = ids.size > 0;
    // Sequence restarts when the local server restarts.
    if (data.messages.length && data.messages.at(-1).id < latestId) { ids.clear(); latestId = 0; }
    updateIdentity(data.nickname);
    status('terhubung', true);
    window.gameUI.load();
    if (!reconnect) system(`Kamu masuk sebagai ${nickname}. Selamat datang di #ruang-bersama. Ketik /help untuk bantuan.`);
    for (const message of data.messages) renderMessage(message);
    if (!reconnect) scrollBottom();
  });
  source.addEventListener('message', event => renderMessage(JSON.parse(event.data)));
  source.addEventListener('gifs-ready', event => {
    const pack = JSON.parse(event.data);
    $('announcement').textContent = `${pack.available} GIF lokal sudah tersedia.`;
    if (!$('gif-picker').hidden) loadGifs();
  });
  source.addEventListener('users', event => renderUsers(JSON.parse(event.data)));
  source.addEventListener('game', event => window.gameUI?.render(JSON.parse(event.data)));
  source.addEventListener('identity', event => updateIdentity(JSON.parse(event.data).nickname));
  source.addEventListener('signedout', () => leaveUI());
  source.onerror = async () => {
    if (!nickname) return;
    status('koneksi terputus · mencoba lagi');
    try {
      const state = await api('/api/session');
      if (!state.nickname) { leaveUI(); $('join-error').textContent = 'Sesi berakhir. Masukkan nickname untuk bergabung lagi.'; }
      else if (state.connections >= 5 && source?.readyState !== EventSource.OPEN) {
        source?.close();
        status('batas tab tercapai');
        $('send-error').textContent = 'Maksimum 5 tab per sesi. Tutup tab lain, lalu muat ulang halaman ini.';
      }
    } catch { /* EventSource reconnects automatically when the server returns. */ }
  };
  $('message').focus();
}
function leaveUI() {
  source?.close(); source = undefined;
  nickname = ''; people = []; ids.clear(); latestId = 0;
  clearGif();
  $('messages').replaceChildren();
  $('welcome').hidden = false;
  $('chat-input').hidden = true;
  $('new-messages').hidden = true;
  $('room-layout').className = 'room-layout';
  $('chat-heading').hidden = true;
  $('game-pane').hidden = true;
  log.hidden = false;
  window.gameUI?.clear();
  $('online-count').textContent = '—';
  const item = document.createElement('li'); item.className = 'empty-person'; item.textContent = 'Masuk untuk melihat siapa yang ada di sini.';
  $('users').replaceChildren(item);
  status('jaringan lokal');
  $('nickname').focus();
}
$('join-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('join-error').textContent = '';
  $('join-button').disabled = true;
  $('join-button').textContent = 'Masuk…';
  try {
    const result = await api('/api/join', { nickname: $('nickname').value.trim() });
    enter(result.nickname);
  } catch (error) { $('join-error').textContent = error.status ? error.message : 'Server tidak terjangkau. Periksa koneksi Wi-Fi lalu coba lagi.'; }
  finally { $('join-button').disabled = false; $('join-button').textContent = 'Masuk ↵'; }
});
async function command(text) {
  const [name, ...args] = text.split(/\s+/);
  switch (name.toLowerCase()) {
    case '/help': system('/help — bantuan\n/who — siapa online\n/clear — bersihkan layar kamu\n/nick nama — ganti nickname\n/leave — keluar ruang\n\nIni ruang chat. Perintah tidak menjalankan shell komputer. Pesan terakhir tersedia selama server hidup.'); break;
    case '/who': system(`Online (${people.length}): ${people.map(p => p.nickname).join(', ') || 'menunggu koneksi'}`); break;
    case '/clear': $('messages').replaceChildren(); system('Layar dibersihkan. Pesan di perangkat lain tetap ada.'); break;
    case '/nick': {
      if (args.length !== 1) throw new Error('Gunakan /nick nama_baru');
      const result = await api('/api/join', { nickname: args[0] });
      updateIdentity(result.nickname);
      system(`Nickname kamu sekarang ${nickname}.`);
      break;
    }
    case '/leave': await api('/api/leave', {}); leaveUI(); break;
    default: throw new Error('Perintah tidak dikenal. Ketik /help untuk bantuan.');
  }
}
$('message-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (pending) return;
  const input = $('message');
  const text = input.value.trim();
  if (!text) return;
  $('send-error').textContent = '';
  if (!connected && !text.startsWith('/')) { $('send-error').textContent = 'Tunggu sampai koneksi tersambung lagi.'; return; }
  pending = true; composerState();
  try {
    if (text.startsWith('/')) await command(text);
    else await api('/api/message', { text });
    if (input.value.trim() === text) input.value = '';
    scrollBottom();
  } catch (error) {
    $('send-error').textContent = error.status || error.message.includes('Gunakan') || error.message.includes('Perintah') ? error.message : 'Pesan gagal terkirim. Periksa koneksi, lalu coba lagi.';
    if (error.status === 401) { leaveUI(); $('join-error').textContent = 'Sesi berakhir. Masuk lagi untuk melanjutkan.'; }
  } finally { pending = false; composerState(); if (nickname) input.focus(); }
});
async function loadGifs() {
  const requestId = ++gifRequest;
  $('gif-status').textContent = 'Memuat koleksi reaksi…';
  $('gif-grid').replaceChildren();
  try {
    const result = await api(`/api/gifs?q=${encodeURIComponent($('gif-search').value.trim())}`);
    if (requestId !== gifRequest || $('gif-picker').hidden) return;
    const items = result.items.filter(item => isGifUrl(item.url));
    $('gif-status').textContent = !result.available ? 'Koleksi GIF lokal belum siap. Minta host menyelesaikan unduhan lalu buka lagi.' : items.length ? `${items.length} reaksi lokal siap dipilih (${result.available}/${result.target} tersedia).` : 'Reaksi belum ada di koleksi. Coba ketawa, kaget, curiga, atau kosongkan pencarian.';
    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button'; button.title = `Kirim GIF: ${item.title}`;
      button.setAttribute('aria-label', `Kirim GIF ${item.title}`);
      const image = document.createElement('img');
      image.src = item.url; image.alt = item.title; image.loading = 'lazy';
      const label = document.createElement('span'); label.textContent = item.title;
      image.addEventListener('error', () => {
        image.hidden = true; button.gifFailed = true; button.disabled = true;
        label.textContent = `${item.title} · tidak tersedia`;
        $('gif-status').textContent = 'Sebagian GIF lokal gagal dimuat. Coba refresh atau pilih reaksi lain.';
      }, { once: true });
      button.append(image, label);
      button.addEventListener('click', () => sendGif(item.id));
      $('gif-grid').append(button);
    }
    composerState();
  } catch (error) {
    if (requestId !== gifRequest || $('gif-picker').hidden) return;
    $('gif-status').textContent = error.status === 404 ? 'Restart server dengan Ctrl+C lalu npm start untuk membuka koleksi GIF.' : 'Koleksi gagal dimuat. Coba cari lagi setelah koneksi tersambung.';
  }
}
async function sendGif(id) {
  if (pending || !connected) return;
  pending = true; composerState();
  $('gif-status').textContent = 'Mengirim GIF…';
  $('send-error').textContent = '';
  try {
    await api('/api/gif', { id });
    clearGif(); scrollBottom();
    $('announcement').textContent = 'GIF terkirim.';
  } catch (error) {
    $('send-error').textContent = error.status ? error.message : 'GIF gagal dikirim. Periksa koneksi lalu coba lagi.';
    $('gif-status').textContent = 'Belum terkirim. Coba pilih GIF lagi.';
    if (error.status === 401) { leaveUI(); $('join-error').textContent = 'Sesi berakhir. Masuk lagi untuk mengirim GIF.'; }
  } finally {
    pending = false; composerState();
    if (nickname && $('gif-picker').hidden) $('message').focus();
  }
}
$('gif-attach').addEventListener('click', () => {
  if (!$('gif-picker').hidden) { clearGif(); $('message').focus(); return; }
  $('gif-picker').hidden = false;
  $('gif-attach').setAttribute('aria-expanded', 'true');
  $('gif-search').focus(); loadGifs();
});
$('gif-close').addEventListener('click', () => { clearGif(); $('gif-attach').focus(); });
$('gif-search').addEventListener('input', loadGifs);
$('gif-search-form').addEventListener('submit', event => { event.preventDefault(); loadGifs(); });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('gif-picker').hidden) { clearGif(); $('gif-attach').focus(); }
});
$('new-messages').addEventListener('click', scrollBottom);
log.addEventListener('scroll', () => { if (log.scrollHeight - log.scrollTop - log.clientHeight < 90) $('new-messages').hidden = true; });
$('copy-link').addEventListener('click', async () => {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const url = location.origin;
  if (local) {
    $('copy-status').textContent = 'Untuk teman, gunakan alamat Wi-Fi yang tercetak di terminal server.';
    return;
  }
  const input = $('share-url');
  input.hidden = false; input.value = url; input.focus(); input.select();
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(url);
    else if (!document.execCommand('copy')) throw new Error('copy');
    $('copy-status').textContent = 'Link tersalin. Kirim ke teman satu Wi-Fi.';
    input.hidden = true;
    $('copy-link').focus();
  } catch { $('copy-status').textContent = 'Salin alamat di bawah secara manual.'; }
});

// Undercover UI shares the main asset so older running servers can load it.
(() => {
  let state;
  let live = false;
  let busy = false;
  let reveal = false;
  let loading = false;
  const roles = { villager: 'Villager', undercover: 'Undercover', mrwhite: 'Mr. White' };
  const currentName = id => state?.players.find(p => p.id === id)?.nickname ?? 'pemain';
  function controls() {
    for (const element of $('game-pane').querySelectorAll('button, input')) element.disabled = busy || !live || !state;
    $('game-retry').disabled = loading || !live;
    if (!state) return;
    const me = state.me;
    const host = me?.id === state.hostId;
    const lobby = state.phase === 'lobby';
    $('game-join').hidden = !lobby || !!me;
    $('game-start').hidden = !lobby || !host;
    $('game-start').disabled ||= state.players.length < 4 || state.players.some(p => !p.online);
    $('game-leave').hidden = !me || state.phase === 'finished';
    $('game-reset').hidden = !host || lobby;
    $('game-reset').textContent = state.phase === 'finished' ? 'Main lagi / buka lobi' : 'Batalkan game';
    const skipId = state.phase === 'clues' ? state.turnId : state.phase === 'white-guess' ? state.whiteId : null;
    $('game-skip').hidden = !host || !skipId || state.players.some(p => p.id === skipId && p.online);
    $('clue-form').hidden = state.phase !== 'clues' || state.turnId !== me?.id;
    $('guess-form').hidden = state.phase !== 'white-guess' || state.whiteId !== me?.id;
    for (const button of $('game-players').querySelectorAll('button')) button.disabled ||= !!me?.voted;
  }
  async function load() {
    if (loading || !live) return;
    loading = true;
    controls();
    try {
      const next = await api('/api/game');
      if (!next || !Array.isArray(next.players) || typeof next.phase !== 'string') throw new Error('invalid-game-state');
      $('game-error').textContent = '';
      render(next);
    } catch (error) {
      if (state) return; // A newer SSE snapshot may already have loaded the game.
      $('game-status').textContent = 'Lobi Undercover belum tersedia.';
      $('game-error').textContent = error.status === 404
        ? 'Server masih versi chat lama. Di terminal server tekan Ctrl+C, jalankan npm start lagi dari folder lan-chat, lalu muat ulang halaman ini.'
        : 'Lobi gagal dimuat. Periksa koneksi atau restart server, lalu tekan Coba lagi.';
      $('game-retry').hidden = false;
    } finally { loading = false; controls(); }
  }
  async function action(name, extra = {}) {
    if (!state || busy || !live) return;
    busy = true;
    $('game-error').textContent = '';
    controls();
    try {
      const next = await api('/api/game', { action: name, gameId: state.id, phase: state.phase, round: state.round, ...extra });
      if (name === 'clue') $('clue-text').value = '';
      if (name === 'guess') $('guess-text').value = '';
      render(next);
    } catch (error) {
      $('game-error').textContent = error.status ? error.message : 'Aksi gagal terkirim. Periksa koneksi lalu coba lagi.';
    } finally { busy = false; controls(); }
  }
  function render(next) {
    if (state && next.revision < state.revision) return;
    if (state?.id !== next.id || state?.me?.id !== next.me?.id) {
      reveal = false;
      $('clue-text').value = '';
      $('guess-text').value = '';
      $('game-error').textContent = '';
    }
    state = next;
    $('game-retry').hidden = true;
    const me = state.me;
    const phase = state.phase;
    $('game-round').textContent = phase === 'lobby' ? 'LOBI' : phase === 'finished' ? 'SELESAI' : `RONDE ${state.round}`;
    let text;
    if (phase === 'lobby') text = me ? (me.id === state.hostId ? `Kamu host. ${state.players.length}/12 pemain siap; mulai setelah minimal 4 orang bergabung.` : `Menunggu ${currentName(state.hostId)} memulai game.`) : 'Klik Gabung game untuk bermain. Pemain pertama menjadi host.';
    if (phase === 'clues') text = `Giliran ${currentName(state.turnId)} memberi petunjuk.${state.turnId === me?.id ? ' Itu kamu!' : ' Perhatikan petunjuknya.'}`;
    if (phase === 'voting') text = `Diskusi lewat chat di layar ini, lalu pilih siapa yang dicurigai. ${state.voteCount}/${state.players.filter(p => p.alive).length} suara masuk.${me?.voted ? ' Suaramu sudah dicatat.' : ''}`;
    if (phase === 'white-guess') text = `${currentName(state.whiteId)} adalah Mr. White dan punya satu kesempatan menebak kata Villager.`;
    if (phase === 'finished') text = state.result.reason;
    if (!me && phase !== 'lobby' && phase !== 'finished') text += ' Kamu menonton; tunggu lobi berikutnya untuk ikut.';
    else if (me && !me.alive && phase !== 'finished' && state.whiteId !== me.id) text += ' Kamu sudah gugur, tetapi masih bisa mengikuti game.';
    $('game-status').textContent = live ? text : 'Koneksi terputus. Menunggu server tersambung lagi…';
    $('game-notice').textContent = state.notice;
    $('white-reveal').hidden = phase !== 'white-guess';
    $('white-description').textContent = phase === 'white-guess'
      ? `${currentName(state.whiteId)} tereliminasi lewat voting sebagai Mr. White. ${state.whiteId === me?.id ? 'Kamu punya satu kesempatan: isi tebakan kata Villager di bawah.' : 'Tunggu satu tebakan terakhir darinya sebelum game dilanjutkan.'}`
      : '';
    $('game-secret').hidden = !me || phase === 'lobby' || phase === 'finished';
    $('secret-hint').textContent = me?.isWhite ? 'Kamu Mr. White. Tangkap kata Villager dari petunjuk pemain lain.' : 'Hanya untuk kamu. Kata mirip belum tentu berarti teman satu tim.';
    $('secret-word').textContent = reveal ? (me?.isWhite ? 'Kamu Mr. White — tanpa kata.' : me?.word ?? '') : '';
    $('secret-word').hidden = !reveal;
    $('toggle-secret').textContent = reveal ? 'Sembunyikan' : 'Lihat kata';
    $('toggle-secret').setAttribute('aria-expanded', String(reveal));
    $('game-player-count').textContent = `Pemain (${state.players.length}/12)`;
    const activeVote = phase === 'voting' && me?.alive;
    const activeElementId = document.activeElement?.id;
    $('game-players').replaceChildren();
    for (const player of state.players) {
      const li = document.createElement('li');
      li.className = `game-player${player.alive ? '' : ' eliminated'}${player.id === state.turnId ? ' current-turn' : ''}`;
      const info = document.createElement('div');
      const name = document.createElement('strong'); name.textContent = player.nickname;
      const detail = document.createElement('span');
      detail.textContent = [player.id === me?.id ? 'kamu' : '', player.id === state.hostId ? 'host' : '', !player.online ? 'offline' : '', !player.alive ? 'gugur' : '', player.id === state.turnId ? 'giliran petunjuk' : ''].filter(Boolean).join(' · ') || 'siap';
      info.append(name, detail);
      li.append(info);
      if (player.role) {
        const badge = document.createElement('span');
        badge.className = 'role-badge';
        badge.textContent = roles[player.role];
        li.append(badge);
      }
      if (activeVote && player.alive && player.id !== me.id) {
        const button = document.createElement('button');
        button.id = `vote-${player.id}`;
        button.type = 'button'; button.textContent = 'Vote';
        button.setAttribute('aria-label', `Vote eliminasi ${player.nickname}`);
        button.addEventListener('click', () => action('vote', { targetId: player.id }));
        li.append(button);
      }
      $('game-players').append(li);
    }
    if (!state.players.length) {
      const empty = document.createElement('li'); empty.className = 'game-empty'; empty.textContent = 'Belum ada pemain. Jadilah yang pertama bergabung.'; $('game-players').append(empty);
    }
    if (activeElementId?.startsWith('vote-')) document.getElementById(activeElementId)?.focus();
    $('game-result').hidden = phase !== 'finished';
    $('game-roster').hidden = phase === 'finished';
    $('result-title').textContent = phase === 'finished' ? `Pemenang: ${state.result.winner === 'mrwhite' ? 'Mr. White' : state.result.winner === 'villager' ? 'Villager' : 'tim penyusup'}` : '';
    $('result-words').textContent = state.words ? `Kata Villager: ${state.words.villager} / Kata Undercover: ${state.words.undercover}` : '';
    $('result-players').replaceChildren();
    if (phase === 'finished') {
      for (const player of state.players) {
        const row = document.createElement('tr');
        const name = document.createElement('th');
        name.setAttribute('scope', 'row');
        name.textContent = player.nickname;
        const outcome = document.createElement('span');
        outcome.className = 'result-outcome';
        outcome.textContent = player.alive ? 'bertahan' : 'gugur';
        name.append(outcome);
        const role = document.createElement('td');
        role.textContent = roles[player.role];
        const word = document.createElement('td');
        word.textContent = player.role === 'mrwhite' ? 'Tanpa kata' : player.word;
        row.append(name, role, word);
        $('result-players').append(row);
      }
    }
    $('clue-history').hidden = !state.clues.length;
    $('clue-list').replaceChildren();
    for (const clue of [...state.clues].reverse()) {
      const item = document.createElement('li');
      const meta = document.createElement('span'); meta.textContent = `R${clue.round} / ${clue.nickname}`;
      const content = document.createElement('p'); content.textContent = clue.text;
      item.append(meta, content); $('clue-list').append(item);
    }
    controls();
  }
  $('game-retry').addEventListener('click', load);
  $('game-join').addEventListener('click', () => action('join'));
  $('game-start').addEventListener('click', () => action('start'));
  $('game-leave').addEventListener('click', () => {
    if (state.phase === 'lobby' || confirm('Keluar game? Kamu akan gugur dan tidak bisa ikut lagi sampai lobi berikutnya.')) action('leave');
  });
  $('game-skip').addEventListener('click', () => {
    if (confirm('Pemain offline ini akan gugur. Lewati sekarang?')) action('skip');
  });
  $('game-reset').addEventListener('click', () => {
    if (state.phase === 'finished' || confirm('Batalkan permainan dan buka lobi baru untuk semua pemain?')) action('reset');
  });
  $('toggle-secret').addEventListener('click', () => { reveal = !reveal; if (state) render(state); });
  $('clue-form').addEventListener('submit', event => { event.preventDefault(); action('clue', { text: $('clue-text').value }); });
  $('guess-form').addEventListener('submit', event => { event.preventDefault(); action('guess', { text: $('guess-text').value }); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && reveal) { reveal = false; if (state) render(state); } });
  window.gameUI = {
    render, load,
    connection(value) { live = value; if (state) render(state); else controls(); },
    clear() { state = undefined; reveal = false; live = false; $('secret-word').textContent = ''; $('secret-word').hidden = true; $('clue-text').value = ''; $('guess-text').value = ''; },
  };
})();

(async () => {
  try { $('nickname').value = localStorage.getItem('sidequest_nickname') || ''; } catch {}
  try {
    const result = await api('/api/session');
    if (result.nickname) enter(result.nickname);
  } catch { $('join-error').textContent = 'Server belum terjangkau. Pastikan server berjalan lalu muat ulang.'; }
})();
