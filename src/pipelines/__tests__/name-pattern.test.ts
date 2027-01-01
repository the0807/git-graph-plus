import { describe, expect, it } from 'vitest';
import { namePattern } from '../name-pattern';

const among = (pattern: ReturnType<typeof namePattern>, names: string[]) => names.filter(name => pattern.matches(name));

describe('namePattern', () => {
  it('takes a matrix value written in the file, or the expression itself, which a skipped job keeps', () => {
    const name = 'test (${{ matrix.os }})';
    const names = ['test (linux)', 'test (mac)', 'test (bsd)', name, 'test', 'test (linux) x'];
    expect(among(namePattern(name, { os: ['linux', 'mac'] }), names)).toEqual(['test (linux)', 'test (mac)', name]);
    const unknown: (Record<string, string[] | null> | undefined)[] = [undefined, {}, { os: null }];
    for (const matrix of unknown) expect(among(namePattern(name, matrix), names)).toEqual(['test (linux)', 'test (mac)', 'test (bsd)', name]);
  });

  it('has the values of a matrix after a name without any', () => {
    expect(among(namePattern('test', { os: ['a'] }), ['test', 'test (a, 1)', 'test a', 'tests (a)'])).toEqual(['test', 'test (a, 1)']);
    expect(among(namePattern('call', undefined, true), ['call', 'call / a', 'call (a) / b', 'caller'])).toEqual(['call', 'call / a']);
    expect(among(namePattern('call', {}, true), ['call', 'call / a', 'call (a) / b'])).toEqual(['call', 'call / a', 'call (a) / b']);
  });

  it('takes a name without the space at an end whose expression gave nothing', () => {
    expect(among(namePattern("iOS ${{ matrix.free && '(free)' || '' }}", {}), ['iOS', 'iOS (free)', 'iOSx', 'iO'])).toEqual(['iOS', 'iOS (free)']);
    expect(among(namePattern('${{ x }} lint'), ['lint', 'a lint', 'splint'])).toEqual(['lint', 'a lint']);
    expect(among(namePattern('call ${{ x }}', undefined, true), ['call', 'call / a', 'call b / a'])).toEqual(['call', 'call / a', 'call b / a']);
  });

  it('takes other characters as they are', () => {
    const name = 'build (c++ / [x]) * .';
    expect(among(namePattern(name), [name, 'build (ccc / x) ab z'])).toEqual([name]);
  });

  it('tells how much of a name is written out', () => {
    expect(['ab ${{ x }}c', 'abc'].map(name => namePattern(name)).map(({ fixed, literal }) => ({ fixed, literal }))).toEqual([{ fixed: 4, literal: false }, { fixed: 3, literal: true }]);
    expect(namePattern('abc', {}).literal).toBe(false);
  });

  it('answers soon for a name made to take long', () => {
    const from = performance.now();
    expect(namePattern('${{ x }}a'.repeat(40) + 'b').matches('a'.repeat(10_000))).toBe(false);
    // Following one way at a time would take years.
    expect(performance.now() - from).toBeLessThan(2000);
  });
});
