import { delimiter } from 'path';
import { describe, expect, it } from 'vitest';
import { pathWithRealGit } from './apple-git';

describe('pathWithRealGit', () => {
  it('leaves PATH alone on other platforms and where no git is on it', () => {
    const path = ['/usr/bin', '/bin'].join(delimiter);
    expect(pathWithRealGit(path, 'linux')).toBe(path);
    expect(pathWithRealGit(path, 'win32')).toBe(path);
    expect(pathWithRealGit('/no-such-folder', 'darwin')).toBe('/no-such-folder');
  });
});
