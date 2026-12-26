import { describe, it, expect } from 'vitest';
import { safeRemoteUrl, shortRemoteUrl } from '../remote-address';

describe('safeRemoteUrl', () => {
  it('hides a password or token, and leaves an address without one alone', () => {
    const cases: [string, string][] = [
      ['https://me:ghp_secret@github.com/o/r.git', 'https://***@github.com/o/r.git'],
      ['https://ghp_secret@github.com/o/r.git', 'https://***@github.com/o/r.git'],
      ['https://me:p@ss@host/o/r', 'https://***@host/o/r'],
      ['HTTP://me:pw@host:8080/r', 'HTTP://***@host:8080/r'],
      ['ssh://git:pw@host:22/o/r', 'ssh://git:***@host:22/o/r'],
      ['ssh://git@host/o/r', 'ssh://git@host/o/r'],
      ['git@github.com:o/r.git', 'git@github.com:o/r.git'],
      ['https://host/o/r@v1', 'https://host/o/r@v1'],
      ['/srv/git/r.git', '/srv/git/r.git'],
      ['', ''],
    ];
    for (const [url, shown] of cases) expect(safeRemoteUrl(url), url).toBe(shown);
  });
});

describe('shortRemoteUrl', () => {
  it('keeps the host and path of an address, and a local path whole', () => {
    const cases: [string, string][] = [
      ['https://github.com/o/r.git', 'github.com/o/r'],
      ['https://***@github.com/o/r/', 'github.com/o/r'],
      ['git@github.com:o/r.git', 'github.com/o/r'],
      ['work:/srv/r.git', 'work/srv/r'],
      ['ssh://git@host:2222/o/r.git', 'host:2222/o/r'],
      ['/srv/git/r.git', '/srv/git/r.git'],
      ['../r.git', '../r.git'],
      ['C:\\git\\r.git', 'C:\\git\\r.git'],
      ['C:/git/r.git', 'C:/git/r.git'],
      ['file:///srv/r.git', 'file:///srv/r.git'],
      ['', ''],
    ];
    for (const [url, shown] of cases) expect(shortRemoteUrl(url), url).toBe(shown);
  });
});
