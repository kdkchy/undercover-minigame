import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const TARGET_GIFS = 100;
export const GIF_DIRECTORY = fileURLToPath(new URL('./.data/gifs/', import.meta.url));
export const MAX_GIF_BYTES = 8 * 1024 * 1024;

export function inspectGif(bytes) {
  const invalid = () => { throw new Error('Bukan GIF animasi yang valid.'); };
  if (bytes.length < 14 || !['GIF87a', 'GIF89a'].includes(bytes.toString('latin1', 0, 6))) invalid();
  const width = bytes.readUInt16LE(6), height = bytes.readUInt16LE(8);
  if (!width || !height || width > 2048 || height > 2048) invalid();
  let cursor = 13 + (bytes[10] & 128 ? 3 * (2 ** ((bytes[10] & 7) + 1)) : 0);
  let frames = 0;
  const blocks = () => {
    while (cursor < bytes.length) {
      const size = bytes[cursor++];
      if (!size) return;
      cursor += size;
      if (cursor > bytes.length) invalid();
    }
    invalid();
  };
  while (cursor < bytes.length) {
    const marker = bytes[cursor++];
    if (marker === 0x3b) {
      if (frames < 2 || cursor !== bytes.length) invalid();
      return { width, height, frames };
    }
    if (marker === 0x21) { if (cursor >= bytes.length) invalid(); cursor++; blocks(); }
    else if (marker === 0x2c) {
      if (cursor + 9 > bytes.length) invalid();
      const left = bytes.readUInt16LE(cursor), top = bytes.readUInt16LE(cursor + 2);
      const w = bytes.readUInt16LE(cursor + 4), h = bytes.readUInt16LE(cursor + 6);
      if (!w || !h || left + w > width || top + h > height) invalid();
      const packed = bytes[cursor + 8];
      cursor += 9 + (packed & 128 ? 3 * (2 ** ((packed & 7) + 1)) : 0);
      if (cursor >= bytes.length || bytes[cursor] < 2 || bytes[cursor] > 8) invalid();
      cursor++;
      if (!bytes[cursor]) invalid();
      blocks();
      if (++frames > 600) invalid();
    } else invalid();
  }
  invalid();
}

export function loadGifCatalog(directory = GIF_DIRECTORY) {
  let entries;
  try { entries = JSON.parse(readFileSync(join(directory, 'catalog.json'), 'utf8')).items; }
  catch { return []; }
  if (!Array.isArray(entries)) return [];
  const seen = new Set();
  return entries.filter(item => {
    if (!item || !/^[a-f0-9]{64}$/.test(item.id) || seen.has(item.id) || typeof item.title !== 'string' || typeof item.tags !== 'string') return false;
    try {
      const stat = statSync(join(directory, `${item.id}.gif`));
      if (!stat.isFile() || stat.size < 14 || stat.size > MAX_GIF_BYTES || stat.size !== item.bytes) return false;
    } catch { return false; }
    seen.add(item.id);
    return true;
  }).slice(0, TARGET_GIFS).map(item => ({ ...item, title: item.title.slice(0, 120), tags: item.tags.slice(0, 1000), url: `/gifs/${item.id}.gif`, source: '/gif-credits' }));
}

export function searchGifs(query = '', items = loadGifCatalog()) {
  const words = query.toLocaleLowerCase('id-ID').trim().split(/\s+/).filter(Boolean);
  return items.filter(gif => words.every(word => `${gif.title} ${gif.tags}`.toLocaleLowerCase('id-ID').includes(word)));
}

const TAGS = [
  [/laugh|lol|haha|cackle|funny|lmao/i, 'Ketawa', 'ketawa ngakak wkwk lucu haha laugh lol'],
  [/shock|surpris|wow|amaze|mind.blown|whoa/i, 'Kaget', 'kaget terkejut wow omg shocked surprise'],
  [/confus|wtf|what|why|huh/i, 'Bingung', 'bingung hah kenapa confused what why'],
  [/think|smart|hmm|skeptic|side.eye|suspicious/i, 'Curiga', 'curiga mikir pikir bohong ragu think suspicious'],
  [/eye.roll|eyeroll|facepalm|disappoint/i, 'Aduh', 'aduh kecewa malu facepalm eye roll'],
  [/thumb|high.five|nice|good|great|clap|applau/i, 'Mantap', 'mantap bagus keren gg clap applause nice'],
  [/happy|dance|dancing|excit|party|celebrat|yas|yay/i, 'Senang', 'senang happy rayakan dance menang hore'],
  [/sad|cry|tear|sob/i, 'Sedih', 'sedih nangis kalah cry sad'],
  [/angry|rage|mad|yell|punch/i, 'Kesal', 'marah kesal angry rage'],
  [/tired|sleep|bored|yawn/i, 'Capek', 'capek ngantuk bosan lelah tired sleep bored'],
  [/bye|goodbye|leave|wave/i, 'Dadah', 'bye dadah pulang sampai jumpa goodbye'],
  [/\bno\b|nope|headshake|asif|whatever/i, 'Tidak', 'tidak jangan tolak no nope'],
  [/\byes\b|nod|\bok\b|okay|yess/i, 'Setuju', 'setuju benar betul iya yes ok'],
  [/love|heart|kiss|wink/i, 'Suka', 'suka sayang love heart wink'],
  [/fear|scare|panic|run|running|fast/i, 'Panik', 'panik takut kabur lari panic scared run'],
  [/popcorn|watch|wait|look|stare/i, 'Nonton', 'nonton tunggu drama menunggu watching wait'],
];
export function describeGif(path) {
  const name = path.split('/').at(-1).replace(/\.gif$/i, '').replace(/[-_]+/g, ' ').trim();
  const context = `${path} ${name}`;
  const found = TAGS.filter(([pattern]) => pattern.test(context));
  const animal = /cat|kitten|dog|puppy|bear|duck|animal/i.test(context) ? 'hewan kucing anjing beruang bebek animal cat dog' : '';
  return { title: `${found[0]?.[1] ?? 'Reaksi'} · ${name}`.slice(0, 120), tags: `${name} ${found.map(t => t[2]).join(' ')} ${animal}`.slice(0, 1000) };
}
