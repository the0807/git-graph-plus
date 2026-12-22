import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { imageProblems } from '../check-images.mjs';
import { createManifest } from '../manifest.mjs';

const ROOT = resolve(__dirname, '../..');
const json = (file: string) => JSON.parse(readFileSync(join(ROOT, file), 'utf8'));

/** A PNG as far as its header goes, padded to `bytes`. */
function png(width: number, height: number, bytes = 100, animated = false): Buffer {
  const file = Buffer.alloc(Math.max(bytes, 57));
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(file);
  file.writeUInt32BE(13, 8);
  file.write('IHDR', 12, 'latin1');
  file.writeUInt32BE(width, 16);
  file.writeUInt32BE(height, 20);
  file.writeUInt32BE(8, 33);
  file.write(animated ? 'acTL' : 'IDAT', 37, 'latin1');
  return file;
}

const good = () => ({
  icon: 'icon.png',
  cover: { path: 'cover.png', alt: 'Cover' },
  screenshots: [{ path: 'one.png', alt: 'One' }],
});
type Listing = { icon?: string; cover?: { path: string; alt: string }; screenshots?: { path: string; alt: string }[] };

function check(files: Record<string, Buffer> = {}, listing: Listing = good()) {
  const all: Record<string, Buffer> = { 'icon.png': png(128, 128), 'cover.png': png(800, 500), 'one.png': png(1280, 800), ...files };
  return imageProblems(listing, async path => {
    if (!all[path]) throw new Error('missing');
    return all[path];
  });
}

describe('imageProblems', () => {
  it('accepts images at the limits', async () => {
    expect(await check()).toEqual([]);
  });

  it.each<[string, Record<string, Buffer>, RegExp]>([
    ['a small cover', { 'cover.png': png(799, 500) }, /cover\.png is 799x500, under 800x500/],
    ['a large cover', { 'cover.png': png(800, 500, 1024 * 1024 + 1) }, /cover\.png .*over 1024 KB/],
    ['a small screenshot', { 'one.png': png(1279, 800) }, /one\.png is 1279x800, under 1280x800/],
    ['a large screenshot', { 'one.png': png(1280, 800, 1536 * 1024 + 1) }, /one\.png .*over 1536 KB/],
    ['an icon that is not square', { 'icon.png': png(256, 128) }, /icon\.png is not square/],
    ['a large icon', { 'icon.png': png(128, 128, 256 * 1024 + 1) }, /icon\.png .*over 256 KB/],
    ['another format', { 'one.png': Buffer.from('GIF89a') }, /one\.png is not a PNG/],
    ['an animated image', { 'one.png': png(1280, 800, 100, true) }, /one\.png is animated/],
  ])('reports %s', async (_name, files, problem) => {
    expect(await check(files)).toEqual([expect.stringMatching(problem)]);
  });

  it('reports what the listing lacks', async () => {
    expect(await check({}, {})).toEqual(['the listing has no icon', 'the listing has no cover', 'the listing has no screenshots']);
    expect(await check({}, { ...good(), cover: { path: 'cover.png', alt: ' ' } })).toEqual(['cover.png has no alt text']);
    expect(await check({}, { ...good(), cover: { path: 'gone.png', alt: 'a' } })).toEqual(['the listing names gone.png, which is missing']);
  });

  it('reports too many screenshots, and too much of them', async () => {
    const screenshots = (count: number) => Array.from({ length: count }, () => ({ path: 'one.png', alt: 'One' }));
    expect(await check({}, { ...good(), screenshots: screenshots(7) })).toEqual(['7 screenshots, over 6']);
    expect(await check({ 'one.png': png(1280, 800, 1500 * 1024) }, { ...good(), screenshots: screenshots(6) }))
      .toEqual([expect.stringMatching(/screenshots .*over 8 MB together/)]);
  });
});

describe('the listing in the manifest', () => {
  it('names the author and a home page, but not the deprecated publisher', () => {
    const manifest = createManifest(json('package.json'), json('package.nls.json'));
    expect(manifest.author).toEqual({ name: 'the0807', url: 'https://github.com/the0807' });
    expect(manifest.homepage).toBe('https://github.com/the0807/git-graph-plus#readme');
    expect(manifest).not.toHaveProperty('publisher');
  });
});
