import { describe, expect, it } from 'vitest';
import { MarkScanner } from '../../ssh/mark-scanner';

const MARK = 'f00dfeed';

function scan(chunks: Buffer[]): (string | { mark: string })[] {
  const seen: (string | { mark: string })[] = [];
  const scanner = new MarkScanner(MARK, {
    data: bytes => {
      const last = seen.at(-1);
      if (typeof last === 'string') seen[seen.length - 1] = last + bytes.toString('latin1');
      else seen.push(bytes.toString('latin1'));
    },
    mark: rest => seen.push({ mark: rest }),
  });
  for (const chunk of chunks) scanner.push(chunk);
  scanner.end();
  return seen;
}

describe('MarkScanner', () => {
  const input = Buffer.from(`one ${MARK.slice(0, 4)} two${MARK} P12\nthree\n${MARK} 0\n`);
  const expected = ['one f00d two', { mark: 'P12' }, 'three\n', { mark: '0' }];

  it('finds marks, and keeps text that only starts like one', () => {
    expect(scan([input])).toEqual(expected);
  });

  it('gives what is left at the end', () => {
    expect(scan([Buffer.from('no mark')])).toEqual(['no mark']);
  });

  it('finds them however the output is cut', () => {
    for (const size of [1, 2, 3, 7, 11]) {
      const chunks = [];
      for (let i = 0; i < input.length; i += size) chunks.push(input.subarray(i, i + size));
      expect(scan(chunks)).toEqual(expected);
    }
  });
});
