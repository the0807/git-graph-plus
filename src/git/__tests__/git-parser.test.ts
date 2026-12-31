import { isLocalBranch } from '../branch-kind';
import { describe, it, expect } from 'vitest';
import { parseLog, parseStatusPorcelainZ, splitStatus, parseRefs, parseBranches, parseTags, parseRemotes, parseStashList, parseWorktreeList, parseLfsFiles, parseLfsLocks, mapSignatureStatus } from '../git-parser';

describe('empty output', () => {
  it('parses to an empty list in every parser', () => {
    const parsers = {
      parseLog, parseRefs, parseStatusPorcelainZ, parseBranches, parseTags, parseRemotes, parseStashList, parseWorktreeList, parseLfsFiles, parseLfsLocks,
    };
    for (const [name, parse] of Object.entries(parsers)) expect(parse(''), name).toEqual([]);
    for (const [name, parse] of Object.entries({ parseLog, parseRefs, parseWorktreeList, parseLfsFiles })) expect(parse('   '), name).toEqual([]);
  });
});

describe('parseLog', () => {
  it('should parse a single commit', () => {
    const raw = '\x01\x02\x03abc123def456\x00abc123d\x00Alice\x00alice@example.com\x002024-01-15T10:30:00+09:00\x00Alice\x00alice@example.com\x002024-01-15T10:30:00+09:00\x00Initial commit\x00\x00';
    const result = parseLog(raw);

    expect(result).toHaveLength(1);
    expect(result[0].hash).toBe('abc123def456');
    expect(result[0].abbreviatedHash).toBe('abc123d');
    expect(result[0].author.name).toBe('Alice');
    expect(result[0].author.email).toBe('alice@example.com');
    expect(result[0].subject).toBe('Initial commit');
    expect(result[0].parents).toEqual([]);
  });

  it('should parse multiple commits', () => {
    const raw =
      '\x01\x02\x03aaa111\x00aaa\x00Alice\x00a@x.com\x002024-01-02\x00Alice\x00a@x.com\x002024-01-02\x00Second commit\x00bbb222 ccc333\x00' +
      '\x01\x02\x03bbb222\x00bbb\x00Bob\x00b@x.com\x002024-01-01\x00Bob\x00b@x.com\x002024-01-01\x00First commit\x00\x00';
    const result = parseLog(raw);

    expect(result).toHaveLength(2);
    expect(result[0].hash).toBe('aaa111');
    expect(result[0].parents).toEqual(['bbb222', 'ccc333']);
    expect(result[1].hash).toBe('bbb222');
    expect(result[1].parents).toEqual([]);
  });

  it('should parse refs with known remotes', () => {
    const raw = '\x01\x02\x03abc123\x00abc\x00Alice\x00a@x.com\x002024-01-01\x00Alice\x00a@x.com\x002024-01-01\x00Commit\x00\x00HEAD -> main, origin/main, tag: v1.0';
    const result = parseLog(raw, ['origin']);

    expect(result[0].refs).toHaveLength(3);
    expect(result[0].refs[0]).toEqual({ type: 'head', name: 'main' });
    expect(result[0].refs[1]).toEqual({ type: 'remote-branch', name: 'main', remote: 'origin' });
    expect(result[0].refs[2]).toEqual({ type: 'tag', name: 'v1.0' });
  });

  describe('edge cases', () => {
    it('a record with no or blank refs has none', () => {
      const raw = '\x01\x02\x03h\x00h\x00A\x00a@x.com\x002024-01-01\x00A\x00a@x.com\x002024-01-01\x00msg\x00\x00';
      expect(parseLog(raw)[0].refs).toEqual([]);
      expect(parseLog(`${raw}   `)[0].refs).toEqual([]);
    });

    it('parses commit body when present', () => {
      const raw = '\x01\x02\x03h\x00h\x00A\x00a@x.com\x002024-01-01\x00A\x00a@x.com\x002024-01-01\x00subject\x00\x00\x00body line\n\nmore';
      const result = parseLog(raw);
      expect(result[0].body).toBe('body line\n\nmore');
    });

    it('does not split a record when commit subject or body contains a stray \\x01', () => {
      // A contributor can put any unicode (including 0x01) in a commit subject
      // or body. The 3-byte sentinel \x01\x02\x03 must not be confused with
      // a lone \x01 in arbitrary content.
      const subjectWithSep = 'subject with \x01 inside';
      const bodyWithSep = 'body has \x01 byte and \x01 again';
      const raw =
        `\x01\x02\x03h1\x00h1\x00A\x00a@x.com\x002024-01-01\x00A\x00a@x.com\x002024-01-01\x00${subjectWithSep}\x00\x00\x00${bodyWithSep}` +
        `\x01\x02\x03h2\x00h2\x00B\x00b@x.com\x002024-01-02\x00B\x00b@x.com\x002024-01-02\x00second\x00h1\x00\x00`;
      const result = parseLog(raw);
      expect(result).toHaveLength(2);
      expect(result[0].subject).toBe(subjectWithSep);
      expect(result[0].body).toBe(bodyWithSep);
      expect(result[1].hash).toBe('h2');
      expect(result[1].parents).toEqual(['h1']);
    });
  });

  describe('defensive field fallbacks', () => {
    it('skips an empty record, trims the hash, and reads missing fields as empty', () => {
      expect(parseLog('\x01\x02\x03')).toEqual([]);
      expect(parseLog('\x01\x02\x03  hashy  \x00short\x00')[0].hash).toBe('hashy');
      const raw = '\x01\x02\x03abc123';
      const result = parseLog(raw);
      expect(result[0].hash).toBe('abc123');
      expect(result[0].abbreviatedHash).toBe('');
      expect(result[0].author.name).toBe('');
      expect(result[0].author.email).toBe('');
      expect(result[0].subject).toBe('');
      expect(result[0].body).toBe('');
      expect(result[0].parents).toEqual([]);
      expect(result[0].refs).toEqual([]);
    });
  });
});

describe('mapSignatureStatus', () => {
  it('maps every code of git', () => {
    // The column may carry a trailing newline.
    for (const code of ['G', 'G\n']) expect(mapSignatureStatus(code, '')).toBe('good');
    for (const code of ['N', ' N ']) expect(mapSignatureStatus(code, '')).toBe('none');
    for (const code of ['', '   ']) expect(mapSignatureStatus(code, '')).toBeUndefined();
    for (const code of ['U', 'X', 'Y', 'E']) expect(mapSignatureStatus(code, ''), code).toBe('unverified');
    expect(mapSignatureStatus('R', '')).toBe('bad');
  });

  it('takes B for a bad signature only if it was checked', () => {
    for (const report of [
      'gpg: Signature made Mon\ngpg: BAD signature from "A"\n',
      'gpg: Signatur vom Montag\ngpg: FALSCHE Signatur von "A"\n',
      'Could not verify signature.\r\nSignature verification failed: incorrect signature\r\n',
    ]) expect(mapSignatureStatus('B', report), report).toBe('bad');
    // No ssh-keygen, and one from before it could check signatures.
    for (const report of ['', '\n', 'unknown option -- Y\nusage: ssh-keygen [-q] [-b bits]\n']) {
      expect(mapSignatureStatus('B', report), report).toBe('unverified');
    }
  });
});

describe('parseRefs', () => {
  it('reads short names, taking a prefix as a remote only when it is a known one', () => {
    const cases: [string, ReturnType<typeof parseRefs>][] = [
      ['HEAD -> main', [{ type: 'head', name: 'main' }]],
      ['HEAD', [{ type: 'head', name: 'HEAD' }]],
      ['tag: v1.0.0', [{ type: 'tag', name: 'v1.0.0' }]],
      ['refs/stash', [{ type: 'stash', name: 'stash' }]],
      ['stash', [{ type: 'stash', name: 'stash' }]],
      ['feature/login', [{ type: 'branch', name: 'feature/login' }]],
      ['main, , origin/main', [{ type: 'branch', name: 'main' }, { type: 'remote-branch', name: 'main', remote: 'origin' }]],
    ];
    for (const [raw, refs] of cases) expect(parseRefs(raw, ['origin']), raw).toEqual(refs);
    expect(parseRefs('origin/main')).toEqual([{ type: 'branch', name: 'origin/main' }]);
  });

  describe('full ref names (--decorate=full)', () => {
    it('parses HEAD, local, remote and tag refs', () => {
      const result = parseRefs('HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1.0, refs/heads/feature/x', ['origin']);
      expect(result).toEqual([
        { type: 'head', name: 'main' },
        { type: 'remote-branch', name: 'main', remote: 'origin' },
        { type: 'tag', name: 'v1.0' },
        { type: 'branch', name: 'feature/x' },
      ]);
    });

    it('tells remotes and look-alike branches apart, and skips the shallow-clone marker', () => {
      // A local branch named like a remote branch stays local.
      expect(parseRefs('refs/heads/origin/x', ['origin'])).toEqual([{ type: 'branch', name: 'origin/x' }]);
      expect(parseRefs('refs/remotes/team/fork/main', ['team', 'team/fork']))
        .toEqual([{ type: 'remote-branch', name: 'main', remote: 'team/fork' }]);
      // An unknown remote is the first segment.
      expect(parseRefs('refs/remotes/upstream/dev')).toEqual([{ type: 'remote-branch', name: 'dev', remote: 'upstream' }]);
      expect(parseRefs('grafted, refs/heads/main')).toEqual([{ type: 'branch', name: 'main' }]);
    });
  });

  describe('edge cases', () => {
    it('keeps a comma inside a ref name', () => {
      expect(parseRefs('HEAD -> refs/heads/main, refs/heads/feat,x, tag: refs/tags/v1,2')).toEqual([
        { type: 'head', name: 'main' },
        { type: 'branch', name: 'feat,x' },
        { type: 'tag', name: 'v1,2' },
      ]);
    });
  });
});

describe('splitStatus', () => {
  it('lists a file in both lists when it has staged and unstaged changes, untracked as U, a nested repo as N', () => {
    const { staged, unstaged } = splitStatus([
      { x: 'M', y: 'M', path: 'both.ts' },
      { x: 'A', y: ' ', path: 'added.ts' },
      { x: ' ', y: 'D', path: 'gone.ts' },
      { x: '?', y: '?', path: 'new.ts' },
      { x: '?', y: '?', path: 'vendor/lib/' },
    ]);
    expect(staged).toEqual([{ path: 'both.ts', status: 'M' }, { path: 'added.ts', status: 'A' }]);
    expect(unstaged).toEqual([
      { path: 'both.ts', status: 'M' },
      { path: 'gone.ts', status: 'D' },
      { path: 'new.ts', status: 'U' },
      { path: 'vendor/lib', status: 'N' },
    ]);
  });
});

describe('parseStatusPorcelainZ', () => {
  it('parses staged, unstaged and untracked entries', () => {
    expect(parseStatusPorcelainZ('M  a.ts\0 M b.ts\0?? c d.ts\0')).toEqual([
      { x: 'M', y: ' ', path: 'a.ts' },
      { x: ' ', y: 'M', path: 'b.ts' },
      { x: '?', y: '?', path: 'c d.ts' },
    ]);
  });

  it('reads a rename as new path plus original, even with " -> " in a name', () => {
    expect(parseStatusPorcelainZ('R  new -> x.ts\0old.ts\0 M z.ts\0')).toEqual([
      { x: 'R', y: ' ', path: 'new -> x.ts', origPath: 'old.ts' },
      { x: ' ', y: 'M', path: 'z.ts' },
    ]);
  });
});

describe('parseBranches', () => {
  it('reads the current mark, hash, upstream, its ahead/behind counts and whether it is gone', () => {
    const raw = [
      '*refs/heads/main\x00abc1234\x00refs/remotes/origin/main\x00ahead 2, behind 1',
      ' refs/heads/ahead\x00h1\x00refs/remotes/origin/ahead\x00ahead 3',
      ' refs/heads/behind\x00h2\x00refs/remotes/origin/behind\x00behind 5',
      ' refs/heads/local-upstream\x00h3\x00refs/heads/main\x00',
      ' refs/heads/none\x00h4\x00\x00',
      // git keeps the upstream config after the remote branch is deleted.
      ' refs/heads/gone\x00h5\x00refs/remotes/origin/gone\x00gone',
    ].join('\n');
    expect(parseBranches(raw).filter(isLocalBranch).map(b => [b.name, b.current, b.hash, b.upstream, b.ahead, b.behind, !!b.upstreamGone])).toEqual([
      ['main', true, 'abc1234', 'origin/main', 2, 1, false],
      ['ahead', false, 'h1', 'origin/ahead', 3, 0, false],
      ['behind', false, 'h2', 'origin/behind', 0, 5, false],
      ['local-upstream', false, 'h3', 'main', 0, 0, false],
      ['none', false, 'h4', undefined, 0, 0, false],
      ['gone', false, 'h5', 'origin/gone', 0, 0, true],
    ]);
  });

  it('tells an upstream in this repository from a remote branch of the same name', () => {
    const raw = ' refs/heads/a\x00h\x00refs/heads/feature/x\x00\n refs/heads/b\x00h\x00refs/remotes/feature/x\x00';
    expect(parseBranches(raw).filter(isLocalBranch).map(b => [b.upstream, !!b.upstreamIsLocal])).toEqual([['feature/x', true], ['feature/x', false]]);
  });

  it('keeps heads/ that is really part of a branch name', () => {
    const raw = ' refs/heads/heads/test\x00h\x00\x00\n refs/remotes/origin/heads/test\x00h\x00\x00';
    expect(parseBranches(raw).map(b => b.name)).toEqual(['heads/test', 'origin/heads/test']);
  });

  it('names a remote branch without remotes/ when a local branch shares its name', () => {
    const raw = ' refs/heads/origin/foo\x00h\x00\x00\n refs/remotes/origin/foo\x00h\x00\x00';
    const result = parseBranches(raw, ['origin']);
    expect(result.map(b => [b.name, b.remote])).toEqual([['origin/foo', undefined], ['origin/foo', 'origin']]);
  });

  describe('edge cases', () => {
    it('drops entries whose name is empty', () => {
      const raw = ' \x00\x00\x00\n refs/heads/main\x00h\x00\x00';
      const result = parseBranches(raw);
      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('main');
    });
  });

  describe('defensive fallbacks', () => {
    it('handles a line with only a name (other fields undefined)', () => {
      const raw = ' refs/heads/lonely';
      const [branch] = parseBranches(raw);
      expect(branch).toMatchObject({ name: 'lonely', hash: '', ahead: 0, behind: 0 });
      expect(branch).toHaveProperty('upstream', undefined);
    });
  });
});

describe('parseTags', () => {
  it('reads lightweight and annotated tags, with the message of an annotated one', () => {
    const raw = [
      'v1.0\x00abc1234\x00commit\x00\x00',
      'v2.0\x00def5678\x00tag\x00Release 2.0\x00',
      'v3.0\x00aaa1111\x00tag\x00Release 3.0\x00Bug fixes\nPerformance improvements',
      // A body without a subject counts as no message.
      'v4.0\x00bbb2222\x00tag\x00\x00body only',
    ].map(record => `${record}\x01\x02\x03`).join('');
    expect(parseTags(raw).map(t => [t.name, t.hash, t.isAnnotated, t.message])).toEqual([
      ['v1.0', 'abc1234', false, undefined],
      ['v2.0', 'def5678', true, 'Release 2.0'],
      ['v3.0', 'aaa1111', true, 'Release 3.0\n\nBug fixes\nPerformance improvements'],
      ['v4.0', 'bbb2222', true, undefined],
    ]);
  });

  it('reads missing fields as empty', () => {
    expect(parseTags('v1')[0]).toMatchObject({ name: 'v1', hash: '', isAnnotated: false });
  });
});

describe('parseRemotes', () => {
  it('joins the fetch and push lines of each remote', () => {
    const raw = [
      'origin\thttps://github.com/user/repo.git (fetch)',
      'origin\tgit@github.com:user/repo.git (push)',
      'upstream\thttps://github.com/org/repo.git (fetch)',
      'upstream\thttps://github.com/org/repo.git (push)',
    ].join('\n');
    expect(parseRemotes(raw)).toEqual([
      { name: 'origin', fetchUrl: 'https://github.com/user/repo.git', pushUrl: 'git@github.com:user/repo.git' },
      { name: 'upstream', fetchUrl: 'https://github.com/org/repo.git', pushUrl: 'https://github.com/org/repo.git' },
    ]);
  });

  describe('edge cases', () => {
    it('ignores malformed lines without a (fetch)/(push) suffix', () => {
      const raw = 'garbage line without suffix\norigin\thttps://x.git (fetch)';
      const result = parseRemotes(raw);
      expect(result).toHaveLength(1);
      expect(result[0].fetchUrl).toBe('https://x.git');
    });

    it('keeps a remote whose URL is a path with spaces', () => {
      const raw = 'local\tC:\\My Repos\\x (fetch)\nlocal\tC:\\My Repos\\x (push)';
      expect(parseRemotes(raw)).toEqual([{ name: 'local', fetchUrl: 'C:\\My Repos\\x', pushUrl: 'C:\\My Repos\\x' }]);
    });

    it("reads a partial clone's fetch URL past its filter", () => {
      const raw = 'origin\thttps://x.git (fetch) [blob:none]\norigin\thttps://x.git (push)';
      expect(parseRemotes(raw)).toEqual([{ name: 'origin', fetchUrl: 'https://x.git', pushUrl: 'https://x.git' }]);
    });
  });
});

describe('parseStashList', () => {
  it('should parse stash entries with parent hash and hash', () => {
    const raw = 'stash@{0}\x00WIP on main: abc1234 Fix bug\x002024-01-15T10:00:00+09:00\x00aaa111 bbb222\x00fff000\nstash@{1}\x00On feature: save work\x002024-01-14T09:00:00+09:00\x00ccc333 ddd444\x00fff111';
    const result = parseStashList(raw);

    expect(result).toHaveLength(2);
    expect(result[0].index).toBe(0);
    expect(result[0].message).toBe('WIP on main: abc1234 Fix bug');
    expect(result[0].parentHash).toBe('aaa111');
    expect(result[0].hash).toBe('fff000');
    expect(result[1].index).toBe(1);
    expect(result[1].parentHash).toBe('ccc333');
    expect(result[1].hash).toBe('fff111');
  });

  describe('edge cases', () => {
    it('leaves out a line without a stash@{N} selector instead of taking it as stash@{0}', () => {
      const raw = 'malformed\x00msg\x00date\x00\x00\nstash@{1}\x00ok\x00date\x00\x00fff111';
      expect(parseStashList(raw).map(s => s.index)).toEqual([1]);
    });
  });

  describe('defensive fallbacks', () => {
    it('leaves out a line without a commit, which no action could name', () => {
      expect(parseStashList('stash@{0}')).toEqual([]);
    });
  });
});

describe('parseWorktreeList', () => {
  it('reads the main worktree first, then linked ones with their branch and state', () => {
    const raw = [
      'worktree /home/user/project\nHEAD h0\nbranch refs/heads/main\n',
      'worktree /tmp/feat\nHEAD h1\nbranch refs/heads/feat/login\n',
      'worktree /tmp/detached\nHEAD h2\ndetached\n',
      'worktree /tmp/flags\nHEAD h3\nbranch refs/heads/a\nlocked\nprunable\n',
      'worktree /tmp/reasons\nHEAD h4\nbranch refs/heads/b\nlocked because reasons\nprunable old worktree\n',
    ].join('\n');
    const plain = { isMain: false, detached: false, locked: false, prunable: false };
    expect(parseWorktreeList(raw)).toMatchObject([
      { ...plain, path: '/home/user/project', hash: 'h0', branch: 'main', isMain: true },
      { ...plain, path: '/tmp/feat', hash: 'h1', branch: 'feat/login' },
      { ...plain, path: '/tmp/detached', hash: 'h2', branch: '', detached: true },
      { ...plain, path: '/tmp/flags', hash: 'h3', branch: 'a', locked: true, prunable: true },
      { ...plain, path: '/tmp/reasons', hash: 'h4', branch: 'b', locked: true, prunable: true },
    ]);
  });

  it('reads the NUL-separated form of -z', () => {
    const raw = 'worktree /p\0HEAD abc123\0branch refs/heads/main\0\0' +
      'worktree /tmp/line\nbreak\0HEAD def456\0detached\0\0';
    const result = parseWorktreeList(raw, '\0');
    expect(result.map(w => [w.path, w.isMain, w.detached])).toEqual([['/p', true, false], ['/tmp/line\nbreak', false, true]]);
  });

  describe('edge cases', () => {
    it('skips blocks without a worktree path', () => {
      const raw = 'worktree /repo/main\nHEAD h\nbranch refs/heads/main\n\n\nHEAD h2\nbranch refs/heads/other\n';
      const result = parseWorktreeList(raw);
      expect(result).toHaveLength(1);
      expect(result[0].path).toBe('/repo/main');
    });
  });
});

describe('parseLfsFiles', () => {
  it('reads oid and path, downloaded (*) or not (-), whatever the path holds', () => {
    const raw = '7fa22a8f5f * assets/images/logo.png\n5f70bf18a0 - data.bin\nabc123 * my file.png\nabc124 - a - b * c.png\n';
    expect(parseLfsFiles(raw)).toEqual([
      { oid: '7fa22a8f5f', path: 'assets/images/logo.png' },
      { oid: '5f70bf18a0', path: 'data.bin' },
      { oid: 'abc123', path: 'my file.png' },
      { oid: 'abc124', path: 'a - b * c.png' },
    ]);
  });

  describe('defensive fallbacks', () => {
    it('skips a line without the `<oid> -|* <path>` shape instead of listing a row with no file', () => {
      expect(parseLfsFiles('just-a-single-line\nabc123 * ok.png\nabc123 - \n')).toEqual([{ oid: 'abc123', path: 'ok.png' }]);
    });
  });
});

describe('parseLfsLocks', () => {
  it('reads no locks from empty or malformed output', () => {
    expect(parseLfsLocks('')).toEqual([]);
    expect(parseLfsLocks('[]')).toEqual([]);
    expect(parseLfsLocks('not json')).toEqual([]);
    expect(parseLfsLocks('{"locks":[]}')).toEqual([]);
  });

  it('reads path, owner name and id from git lfs locks --json', () => {
    const raw = JSON.stringify([
      { id: '12345', path: 'assets/logo.png', owner: { name: 'user1' }, locked_at: '2026-01-01T00:00:00Z' },
      { id: 2, path: 'a\tb.bin', owner: { name: 'bob' } },
    ]);
    expect(parseLfsLocks(raw)).toEqual([
      { path: 'assets/logo.png', owner: 'user1', id: '12345' },
      { path: 'a\tb.bin', owner: 'bob', id: '2' },
    ]);
  });

  it('keeps a lock without an owner, and skips one without a path', () => {
    expect(parseLfsLocks('[{"id":"1","path":"x.bin"},{"id":"2"}]')).toEqual([{ path: 'x.bin', owner: '', id: '1' }]);
  });
});

describe('parseBranches remote resolution', () => {
  it('resolves a remote whose name contains a slash from the full refname', () => {
    const raw = ' refs/remotes/team/fork/feat/x\x00abc1234\x00\x00';
    expect(parseBranches(raw, ['origin', 'team/fork'])[0].remote).toBe('team/fork');
  });

  it('marks the branch <remote>/HEAD points to, and the local one of its name', () => {
    const raw = [
      ' refs/heads/main', ' refs/heads/team/live', ' refs/remotes/origin/HEAD\x00h\x00\x00\x00\x00refs/remotes/origin/team/live',
      ' refs/remotes/origin/main', ' refs/remotes/origin/team/live',
    ].join('\n');
    expect(parseBranches(raw, ['origin']).filter(b => b.isDefault).map(b => b.name)).toEqual(['team/live', 'origin/team/live']);
  });

  it('leaves out the symbolic <remote>/HEAD, which is not a branch', () => {
    const raw = ' refs/remotes/origin/HEAD\x00abc1234\x00\x00\n refs/remotes/origin/main\x00abc1234\x00\x00';
    expect(parseBranches(raw, ['origin']).map(b => b.name)).toEqual(['origin/main']);
  });
});
