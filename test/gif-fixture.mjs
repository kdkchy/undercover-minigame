import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

// Synthetic test-only two-frame GIFs; never installed into the real catalog.
export function animatedGif(index = 0) {
  const one = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  const frame = one.subarray(one.indexOf(0x2c), -1);
  const comment = Buffer.from(String(index));
  return Buffer.concat([one.subarray(0, -1), frame, Buffer.from([0x21, 0xfe, comment.length]), comment, Buffer.from([0, 0x3b])]);
}
export function gifFixture(t, count = 100) {
  const directory = mkdtempSync(join(tmpdir(), 'sidequest-gif-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const items = [];
  for (let i = 0; i < count; i++) {
    const file = animatedGif(i);
    const id = createHash('sha256').update(file).digest('hex');
    writeFileSync(join(directory, `${id}.gif`), file);
    items.push({ id, title: i === 0 ? 'Ketawa' : `Reaksi ${i}`, tags: i === 0 ? 'laugh ketawa lol' : i === 1 ? 'curiga suspicious' : 'reaction', bytes: file.length, width: 1, height: 1, frames: 2, repository: 'test/fixture', upstream: 'https://example.invalid/test-only' });
  }
  writeFileSync(join(directory, 'catalog.json'), JSON.stringify({ items }));
  return { directory, items };
}
