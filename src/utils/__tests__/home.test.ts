import { describe, it, expect } from 'vitest';
import { homedir } from 'os';
import { join } from 'path';
import { expandHome } from '../home';

describe('expandHome', () => {
  it('expands a leading ~ alone or before a separator', () => {
    expect(expandHome('~')).toBe(homedir());
    expect(expandHome('~/wt/feat')).toBe(homedir() + '/wt/feat');
    expect(expandHome('~\\wt')).toBe(homedir() + '\\wt');
  });

  it('leaves other paths alone, including ~user', () => {
    expect(expandHome(join('/tmp', 'x'))).toBe(join('/tmp', 'x'));
    expect(expandHome('~other/x')).toBe('~other/x');
    expect(expandHome('a/~/b')).toBe('a/~/b');
  });
});
