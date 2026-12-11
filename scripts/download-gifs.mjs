import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GIF_DIRECTORY, TARGET_GIFS, MAX_GIF_BYTES, inspectGif, loadGifCatalog, describeGif } from '../gif.mjs';

const SOURCES = [
  { repository: 'matthew-gerstman/slack-emoji-pack', branch: 'main', prefix: 'public/gifs/' },
  { repository: 'milsyobtaf/gifs', branch: 'primary', prefix: '' },
];
const MAX_TOTAL_BYTES = 160 * 1024 * 1024;
const EXCLUDE = /(?:nsfw|nude|naked|porn|sex(?:ual)?|boob|penis|dick|why-are-you-gay|middle-finger|butt|booty)/i;
const headers = { 'User-Agent': 'SideQuest-LAN-GIF-Pack/1.0', Accept: 'application/vnd.github+json' };

const requestSignal = (signal, timeout) => signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout);
async function getJson(url, fetchImpl, signal) {
  const response = await fetchImpl(url, { headers, signal: requestSignal(signal, 20_000), redirect: 'error' });
  if (!response.ok) throw new Error(`Sumber mengembalikan HTTP ${response.status}.`);
  return response.json();
}
async function getBytes(url, fetchImpl, signal) {
  const response = await fetchImpl(url, { signal: requestSignal(signal, 25_000), redirect: 'error' });
  if (!response.ok) throw new Error(`GIF HTTP ${response.status}.`);
  if (Number(response.headers.get('content-length')) > MAX_GIF_BYTES) throw new Error('GIF terlalu besar.');
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > MAX_GIF_BYTES) throw new Error('GIF terlalu besar.');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
async function saveCatalog(directory, items) {
  const pending = join(directory, 'catalog.json.tmp');
  await writeFile(pending, JSON.stringify({ version: 1, target: TARGET_GIFS, items }, null, 2) + '\n');
  await rename(pending, join(directory, 'catalog.json'));
}

export async function downloadGifs({ directory = GIF_DIRECTORY, target = TARGET_GIFS, fetchImpl = fetch, onProgress = () => {}, sources = SOURCES, signal } = {}) {
  signal?.throwIfAborted();
  await mkdir(directory, { recursive: true });
  const items = [];
  for (const item of loadGifCatalog(directory)) {
    try {
      const file = await readFile(join(directory, `${item.id}.gif`));
      inspectGif(file);
      if (createHash('sha256').update(file).digest('hex') !== item.id) continue;
      items.push(item);
    } catch { /* Interrupted or corrupt files are re-downloaded. */ }
  }
  if (items.length >= target) return { complete: true, count: items.length, items };
  const hashes = new Set(items.map(item => item.id));
  const donePaths = new Set(items.map(item => item.upstream));
  let totalBytes = items.reduce((n, item) => n + item.bytes, 0);
  await saveCatalog(directory, items);
  onProgress(`Menyiapkan GIF lokal: ${items.length}/${target}. Internet hanya diperlukan untuk unduhan awal.`);
  const errors = [];
  for (const source of sources) {
    signal?.throwIfAborted();
    if (items.length >= target) break;
    try {
      const branch = await getJson(`https://api.github.com/repos/${source.repository}/branches/${source.branch}`, fetchImpl, signal);
      const revision = branch.commit?.sha;
      if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Revisi sumber tidak valid.');
      const tree = await getJson(`https://api.github.com/repos/${source.repository}/git/trees/${revision}?recursive=1`, fetchImpl, signal);
      if (!Array.isArray(tree.tree)) throw new Error('Daftar sumber tidak valid.');
      const paths = tree.tree.filter(file => file.type === 'blob' && file.path.startsWith(source.prefix) && /\.gif$/i.test(file.path) && !file.path.split('/').includes('..') && file.size >= 14 && file.size <= MAX_GIF_BYTES && !EXCLUDE.test(file.path)).map(file => file.path);
      // Round-robin groups prevent the first alphabetic show/category dominating.
      const groups = new Map();
      for (const path of paths.sort()) {
        const group = path.split('/').at(-1).split(/[-_]/)[0].toLowerCase();
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(path);
      }
      const ordered = [];
      while ([...groups.values()].some(group => group.length)) for (const group of groups.values()) if (group.length) ordered.push(group.shift());
      let failures = 0;
      for (const path of ordered) {
        signal?.throwIfAborted();
        if (items.length >= target) break;
        const encoded = path.split('/').map(encodeURIComponent).join('/');
        const upstream = `https://raw.githubusercontent.com/${source.repository}/${revision}/${encoded}`;
        if (donePaths.has(upstream)) continue;
        try {
          const file = await getBytes(upstream, fetchImpl, signal);
          const dimensions = inspectGif(file);
          const id = createHash('sha256').update(file).digest('hex');
          if (hashes.has(id)) continue;
          if (totalBytes + file.length > MAX_TOTAL_BYTES) throw new Error('Koleksi mencapai batas 160 MB.');
          const temporary = join(directory, `${id}.gif.tmp`);
          await writeFile(temporary, file);
          await rename(temporary, join(directory, `${id}.gif`));
          items.push({ id, ...describeGif(path), ...dimensions, bytes: file.length, upstream, repository: source.repository, revision });
          hashes.add(id); donePaths.add(upstream); totalBytes += file.length;
          await saveCatalog(directory, items);
          failures = 0;
          onProgress(`GIF lokal ${items.length}/${target}: ${path.split('/').at(-1)}`);
        } catch (error) {
          signal?.throwIfAborted();
          errors.push(`${path}: ${error.message}`);
          if (++failures >= 5) { onProgress('Lima unduhan beruntun gagal; mencoba sumber berikutnya.'); break; }
        }
      }
    } catch (error) {
      signal?.throwIfAborted();
      errors.push(`${source.repository}: ${error.message}`); onProgress(`Sumber belum terjangkau: ${source.repository}.`);
    }
  }
  await writeFile(join(directory, 'SOURCES.txt'), 'SideQuest local reaction collection for private LAN use.\nSources: matthew-gerstman/slack-emoji-pack (README: personal/team use), milsyobtaf/gifs.\nOriginal assets remain credited to their creators. Source/revision for every file is in catalog.json. No GIPHY API or GIPHY download endpoint is used.\n');
  return { complete: items.length >= target, count: items.length, items, errors };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await downloadGifs({ onProgress: console.log });
  console.log(`GIF lokal tersedia: ${result.count}/${TARGET_GIFS}.`);
  if (!result.complete) {
    console.error('Unduhan belum lengkap. Sambungkan internet lalu ulangi npm run gifs:download; file yang sudah siap tidak diunduh lagi.');
    for (const error of result.errors.slice(-4)) console.error(error);
    process.exitCode = 1;
  }
}
