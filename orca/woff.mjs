import { deflateSync } from 'zlib';

const HEADER = 44;
const ENTRY = 20;
const align = (/** @type {number} */ n) => (n + 3) & ~3;

/**
 * A TrueType font as WOFF 1.0 (https://www.w3.org/TR/WOFF/): the same tables,
 * each compressed. Orca's directory refuses plugins that hold TTF files.
 * @param {Buffer} ttf
 */
export function toWoff(ttf) {
  const count = ttf.readUInt16BE(4);
  const directory = Buffer.alloc(count * ENTRY);
  /** @type {Buffer[]} */
  const tables = [];
  let offset = HEADER + directory.length;
  let sfntSize = 12 + count * 16;
  for (let i = 0; i < count; i++) {
    const record = 12 + i * 16;
    const start = ttf.readUInt32BE(record + 8);
    const length = ttf.readUInt32BE(record + 12);
    const raw = ttf.subarray(start, start + length);
    const packed = deflateSync(raw, { level: 9 });
    // The format wants a table that doesn't shrink stored as it is.
    const data = packed.length < length ? packed : raw;
    const entry = i * ENTRY;
    ttf.copy(directory, entry, record, record + 4); // tag
    directory.writeUInt32BE(offset, entry + 4);
    directory.writeUInt32BE(data.length, entry + 8);
    directory.writeUInt32BE(length, entry + 12);
    ttf.copy(directory, entry + 16, record + 4, record + 8); // checksum
    const padded = Buffer.alloc(align(data.length));
    data.copy(padded);
    tables.push(padded);
    offset += padded.length;
    sfntSize += align(length);
  }
  const header = Buffer.alloc(HEADER);
  header.write('wOFF', 0, 'latin1');
  ttf.copy(header, 4, 0, 4); // flavor
  header.writeUInt32BE(offset, 8);
  header.writeUInt16BE(count, 12);
  header.writeUInt32BE(sfntSize, 16);
  header.writeUInt16BE(1, 20);
  return Buffer.concat([header, directory, ...tables]);
}
