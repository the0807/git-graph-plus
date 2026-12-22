import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { inflateSync } from 'zlib';
import { toWoff } from '../woff.mjs';

describe('toWoff', () => {
  it('keeps every table of the icon font', () => {
    const ttf = readFileSync(resolve(__dirname, '../../node_modules/@vscode/codicons/dist/codicon.ttf'));
    const woff = toWoff(ttf);
    expect(woff.toString('latin1', 0, 4)).toBe('wOFF');
    expect(woff.readUInt32BE(8)).toBe(woff.length);
    const count = ttf.readUInt16BE(4);
    expect(woff.readUInt16BE(12)).toBe(count);
    for (let i = 0; i < count; i++) {
      const from = 12 + i * 16;
      const to = 44 + i * 20;
      const [offset, packed, length] = [4, 8, 12].map(at => woff.readUInt32BE(to + at));
      const data = woff.subarray(offset, offset + packed);
      const start = ttf.readUInt32BE(from + 8);
      expect(offset % 4).toBe(0);
      expect(woff.toString('latin1', to, to + 4)).toBe(ttf.toString('latin1', from, from + 4));
      expect(length).toBe(ttf.readUInt32BE(from + 12));
      expect((packed < length ? inflateSync(data) : data).equals(ttf.subarray(start, start + length))).toBe(true);
    }
  });
});
