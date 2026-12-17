import { describe, it, expect, afterEach } from 'vitest';
import { lastSegment, pathBelow, samePath, tildePath } from '../path';

describe('samePath', () => {
  it('matches identical paths', () => {
    expect(samePath('/Users/me/proj', '/Users/me/proj')).toBe(true);
  });

  it('matches paths that differ only in separators (git output vs VS Code fsPath)', () => {
    expect(samePath('c:/Users/me/projB', 'c:\\Users\\me\\projB')).toBe(true);
  });

  it('matches paths that differ only in drive-letter case', () => {
    expect(samePath('C:\\Users\\me\\projB', 'c:\\Users\\me\\projB')).toBe(true);
  });

  it('ignores a trailing slash', () => {
    expect(samePath('/Users/me/proj/', '/Users/me/proj')).toBe(true);
  });

  it('does not match different repositories', () => {
    expect(samePath('/Users/me/projA', '/Users/me/projB')).toBe(false);
  });

  describe('case, by platform', () => {
    const realPlatform = process.platform;
    const onPlatform = (platform: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: platform });
    afterEach(() => onPlatform(realPlatform));

    it('tells paths differing in case apart on Linux, where they are two directories', () => {
      onPlatform('linux');
      expect(samePath('/home/me/Repo', '/home/me/repo')).toBe(false);
      expect(samePath('/home/me/repo', '/home/me/repo/')).toBe(true);
    });

    it('takes them as one on Windows and macOS', () => {
      onPlatform('darwin');
      expect(samePath('/Users/me/Repo', '/Users/me/repo')).toBe(true);
      onPlatform('win32');
      expect(samePath('C:\\Work\\Repo', 'c:/work/repo')).toBe(true);
    });
  });

  it('returns false when either path is empty', () => {
    expect(samePath('', '/Users/me/proj')).toBe(false);
    expect(samePath('/Users/me/proj', '')).toBe(false);
  });
});

describe('pathBelow', () => {
  it('gives the part below the folder, from its separator on', () => {
    expect(pathBelow('/home/bob/proj/wt', '/home/bob/proj')).toBe('/wt');
    expect(pathBelow('/home/bob/proj', '/home/bob/proj/')).toBe('');
  });

  it('does not take a folder that only shares a name prefix', () => {
    expect(pathBelow('/home/bobby/x', '/home/bob')).toBeNull();
    expect(pathBelow('/elsewhere', '/home/bob')).toBeNull();
  });

  it('tolerates separators and case as samePath does (git output vs fsPath on Windows)', () => {
    expect(pathBelow('C:/Users/me/proj/wt', 'c:\\Users\\me\\proj')).toBe('/wt');
  });
});

describe('tildePath', () => {
  it('writes a leading home directory as ~', () => {
    expect(tildePath('/home/bob/src/x', '/home/bob')).toBe('~/src/x');
    expect(tildePath('/home/bob', '/home/bob')).toBe('~');
  });

  it('leaves other paths alone, including a home that only matches by prefix or mid-path', () => {
    expect(tildePath('/home/bobby/x', '/home/bob')).toBe('/home/bobby/x');
    expect(tildePath('/mnt/home/bob/x', '/home/bob')).toBe('/mnt/home/bob/x');
    expect(tildePath('/home/bob/x', '')).toBe('/home/bob/x');
  });

  it('matches a Windows home given with backslashes against a forward-slash path', () => {
    expect(tildePath('C:/Users/me/wt', 'C:\\Users\\me')).toBe('~/wt');
  });
});

describe('lastSegment', () => {
  it('takes the last segment with either separator, ignoring trailing ones', () => {
    expect(lastSegment('/Users/me/projB')).toBe('projB');
    expect(lastSegment('C:\\Users\\me\\projB\\')).toBe('projB');
    expect(lastSegment('/Users/me/projB/')).toBe('projB');
  });

  it('is the input without a separator, and empty for an empty path', () => {
    expect(lastSegment('projB')).toBe('projB');
    expect(lastSegment('')).toBe('');
  });
});
