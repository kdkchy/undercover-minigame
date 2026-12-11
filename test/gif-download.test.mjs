import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { downloadGifs } from '../scripts/download-gifs.mjs';
import { loadGifCatalog, inspectGif, describeGif } from '../gif.mjs';
import { gifFixture, animatedGif } from './gif-fixture.mjs';

const revision = 'a'.repeat(40);
const sources = [{ repository: 'test/reactions', branch: 'main', prefix: 'public/gifs/' }];
function network({ failAfter = Infinity } = {}) {
  let downloads = 0;
  const calls = [];
  const fetchImpl = async url => {
    calls.push(url);
    if (url.includes('/branches/')) return Response.json({ commit: { sha: revision } });
    if (url.includes('/git/trees/')) return Response.json({ tree: [
      { type: 'blob', path: 'public/gifs/invalid.gif', size: 100 },
      { type: 'blob', path: 'public/gifs/nsfw-no.gif', size: 100 },
      ...Array.from({ length: 110 }, (_, i) => ({ type: 'blob', path: `public/gifs/${i % 2 ? 'cat-thinking' : 'laughing-man'}-${i}.gif`, size: animatedGif(i).length })),
    ] });
    assert.match(url, /^https:\/\/raw\.githubusercontent\.com\/test\/reactions\/[a-f0-9]{40}\//);
    if (url.endsWith('invalid.gif')) return new Response('<html>not an image</html>');
    if (downloads++ >= failAfter) throw new Error('simulated interruption');
    return new Response(animatedGif(Number(url.match(/-(\d+)\.gif$/)[1])), { headers: { 'Content-Type': 'image/gif' } });
  };
  return { fetchImpl, calls };
}

test('one-time downloader verifies 100 unique animations and the next run works fully offline', async t => {
  const { directory } = gifFixture(t, 0);
  const net = network();
  const result = await downloadGifs({ directory, sources, fetchImpl: net.fetchImpl });
  assert.equal(result.complete, true);
  assert.equal(result.count, 100);
  assert.equal(new Set(result.items.map(gif => gif.id)).size, 100);
  assert.equal(loadGifCatalog(directory).length, 100);
  for (const gif of result.items) {
    assert.ok(inspectGif(readFileSync(join(directory, `${gif.id}.gif`))).frames >= 2);
    assert.ok(gif.upstream.includes(revision));
    assert.ok(!gif.upstream.includes('nsfw'));
  }
  let calls = 0;
  const offline = await downloadGifs({ directory, fetchImpl: () => { calls++; throw new Error('offline'); } });
  assert.equal(offline.complete, true);
  assert.equal(calls, 0, 'ready pack requires no network or API calls');
});

test('an interrupted download resumes; corrupt files and missing files are replaced', async t => {
  const { directory } = gifFixture(t, 0);
  const interrupted = network({ failAfter: 3 });
  const partial = await downloadGifs({ directory, target: 6, sources, fetchImpl: interrupted.fetchImpl });
  assert.equal(partial.complete, false);
  assert.equal(partial.count, 3);
  const resumed = await downloadGifs({ directory, target: 6, sources, fetchImpl: network().fetchImpl });
  assert.equal(resumed.count, 6);
  writeFileSync(join(directory, `${resumed.items[0].id}.gif`), Buffer.alloc(resumed.items[0].bytes));
  unlinkSync(join(directory, `${resumed.items[1].id}.gif`));
  const repaired = await downloadGifs({ directory, target: 6, sources, fetchImpl: network().fetchImpl });
  assert.equal(repaired.complete, true);
  assert.equal(repaired.count, 6);
  for (const gif of repaired.items) assert.ok(inspectGif(readFileSync(join(directory, `${gif.id}.gif`))).frames >= 2);
});

test('catalog exposes only real local assets and names gain Indonesian reaction tags', t => {
  const { directory, items } = gifFixture(t, 2);
  const malicious = [
    ...items,
    { ...items[0], id: '../server', bytes: 100 },
    { ...items[0], id: 'f'.repeat(64), bytes: 100 },
    { ...items[0] },
  ];
  writeFileSync(join(directory, 'catalog.json'), JSON.stringify({ items: malicious }));
  assert.equal(loadGifCatalog(directory).length, 2);
  assert.match(describeGif('public/gifs/cat-thinking.gif').tags, /curiga/);
  assert.match(describeGif('happy-laughing-man.gif').tags, /ketawa/);
  assert.match(describeGif('dog-goodbye.gif').tags, /dadah/);
});

test('background downloads can be cancelled while a source request is pending', async t => {
  const { directory } = gifFixture(t, 0);
  const controller = new AbortController();
  const base = network();
  let pending = false;
  const fetchImpl = (url, options) => {
    if (!url.startsWith('https://raw.')) return base.fetchImpl(url, options);
    pending = true;
    return new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
      setImmediate(() => controller.abort(new Error('cancel download')));
    });
  };
  await assert.rejects(downloadGifs({ directory, sources, fetchImpl, signal: controller.signal }), /cancel download/);
  assert.equal(pending, true);
  assert.equal(loadGifCatalog(directory).length, 0);
});
