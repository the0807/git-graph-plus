import { describe, it, expect } from 'vitest';
import { parseLog, parseStatusPorcelainZ, parseRefs, parseBranches, parseTags, parseRemotes, parseStashList, parseDiff, parseWorktreeList, parseLfsFiles, parseLfsLocks, mapSignatureStatus, parseBisectCulprit } from '../git-parser';
import { splitUpstreamRef, deleteRemoteBranchTarget } from '../upstream-ref';


describe('parseLog', () => {
  it('should return empty array for empty input', () => {
    expect(parseLog('')).toEqual([]);
    expect(parseLog('   ')).toEqual([]);
  });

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
      '\x01\x02\x03aaa111\x00aaa\x00Alice\x00a@x.com\x002024-01-02\x00Alice\x00a@x.com\x002024-01-02\x00Second commit\x00bbb222\x00' +
      '\x01\x02\x03bbb222\x00bbb\x00Bob\x00b@x.com\x002024-01-01\x00Bob\x00b@x.com\x002024-01-01\x00First commit\x00\x00';
    const result = parseLog(raw);

    expect(result).toHaveLength(2);
    expect(result[0].hash).toBe('aaa111');
    expect(result[0].parents).toEqual(['bbb222']);
    expect(result[1].hash).toBe('bbb222');
    expect(result[1].parents).toEqual([]);
  });

  it('should parse merge commit with multiple parents', () => {
    const raw = '\x01\x02\x03merge1\x00mer\x00Alice\x00a@x.com\x002024-01-03\x00Alice\x00a@x.com\x002024-01-03\x00Merge branch\x00parent1 parent2\x00';
    const result = parseLog(raw);

    expect(result).toHaveLength(1);
    expect(result[0].parents).toEqual(['parent1', 'parent2']);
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
    it('record without refs field produces empty refs array', () => {
      const raw = '\x01\x02\x03h\x00h\x00A\x00a@x.com\x002024-01-01\x00A\x00a@x.com\x002024-01-01\x00msg\x00\x00';
      const result = parseLog(raw);
      expect(result[0].refs).toEqual([]);
    });

    it('record with whitespace-only refs field produces empty refs array', () => {
      const raw = '\x01\x02\x03h\x00h\x00A\x00a@x.com\x002024-01-01\x00A\x00a@x.com\x002024-01-01\x00msg\x00\x00   ';
      const result = parseLog(raw);
      expect(result[0].refs).toEqual([]);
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
    it('handles a record with all fields missing (every ?? "" branch)', () => {
      // RECORD_SEP only, no FIELD_SEP — fields[1..11] are undefined
      const raw = '\x01\x02\x03';
      const result = parseLog(raw);
      // Empty trimmed record is filtered out by parseLog
      expect(result).toEqual([]);
    });

    it('handles a record with only a hash (rest of fields undefined)', () => {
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

    it('strips trailing whitespace from hash field', () => {
      const raw = '\x01\x02\x03  hashy  \x00short\x00';
      expect(parseLog(raw)[0].hash).toBe('hashy');
    });
  });
});

describe('mapSignatureStatus', () => {
  it('maps G to good and N to none', () => {
    expect(mapSignatureStatus('G')).toBe('good');
    expect(mapSignatureStatus('N')).toBe('none');
  });

  it('maps every other verification code to unverified', () => {
    for (const code of ['B', 'U', 'X', 'Y', 'R', 'E']) {
      expect(mapSignatureStatus(code)).toBe('unverified');
    }
  });

  it('trims whitespace (the column may carry a trailing newline)', () => {
    expect(mapSignatureStatus('G\n')).toBe('good');
    expect(mapSignatureStatus(' N ')).toBe('none');
  });

  it('returns undefined for an empty code', () => {
    expect(mapSignatureStatus('')).toBeUndefined();
    expect(mapSignatureStatus('   ')).toBeUndefined();
  });
});

describe('parseRefs', () => {
  it('should return empty array for empty input', () => {
    expect(parseRefs('')).toEqual([]);
  });

  it('should parse HEAD pointer', () => {
    const result = parseRefs('HEAD -> main');
    expect(result).toEqual([{ type: 'head', name: 'main' }]);
  });

  it('should parse detached HEAD', () => {
    const result = parseRefs('HEAD');
    expect(result).toEqual([{ type: 'head', name: 'HEAD' }]);
  });

  it('should parse tag', () => {
    const result = parseRefs('tag: v1.0.0');
    expect(result).toEqual([{ type: 'tag', name: 'v1.0.0' }]);
  });

  it('should parse remote branch with known remotes', () => {
    const result = parseRefs('origin/main', ['origin']);
    expect(result).toEqual([{ type: 'remote-branch', name: 'main', remote: 'origin' }]);
  });

  it('should parse slash branch as local without known remotes', () => {
    const result = parseRefs('feature/login');
    expect(result).toEqual([{ type: 'branch', name: 'feature/login' }]);
  });

  it('should parse local branch', () => {
    const result = parseRefs('feature-x');
    expect(result).toEqual([{ type: 'branch', name: 'feature-x' }]);
  });

  it('should parse mixed refs with known remotes', () => {
    const result = parseRefs('HEAD -> main, origin/main, tag: v2.0, feature/test', ['origin']);
    expect(result).toHaveLength(4);
    expect(result[0].type).toBe('head');
    expect(result[1].type).toBe('remote-branch');
    expect(result[2].type).toBe('tag');
    expect(result[3].type).toBe('branch'); // feature/test is local (feature is not a remote)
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

    it('keeps a local branch named like a remote branch local', () => {
      expect(parseRefs('refs/heads/origin/x', ['origin'])).toEqual([{ type: 'branch', name: 'origin/x' }]);
    });

    it('splits a remote whose name contains a slash', () => {
      expect(parseRefs('refs/remotes/team/fork/main', ['team', 'team/fork']))
        .toEqual([{ type: 'remote-branch', name: 'main', remote: 'team/fork' }]);
    });

    it('reads an unknown remote from the first segment', () => {
      expect(parseRefs('refs/remotes/upstream/dev')).toEqual([{ type: 'remote-branch', name: 'dev', remote: 'upstream' }]);
    });

    it('skips the shallow-clone grafted marker', () => {
      expect(parseRefs('grafted, refs/heads/main')).toEqual([{ type: 'branch', name: 'main' }]);
    });

    it('parses the stash ref', () => {
      expect(parseRefs('refs/stash')).toEqual([{ type: 'stash', name: 'stash' }]);
    });
  });

  describe('edge cases', () => {
    it('handles stash refs (refs/stash and stash)', () => {
      expect(parseRefs('refs/stash')).toEqual([{ type: 'stash', name: 'stash' }]);
      expect(parseRefs('stash')).toEqual([{ type: 'stash', name: 'stash' }]);
    });

    it('keeps a comma inside a ref name', () => {
      expect(parseRefs('HEAD -> refs/heads/main, refs/heads/feat,x, tag: refs/tags/v1,2')).toEqual([
        { type: 'head', name: 'main' },
        { type: 'branch', name: 'feat,x' },
        { type: 'tag', name: 'v1,2' },
      ]);
    });

    it('skips blank entries between separators', () => {
      expect(parseRefs('main, , origin/main', ['origin'])).toEqual([
        { type: 'branch', name: 'main' },
        { type: 'remote-branch', name: 'main', remote: 'origin' },
      ]);
    });

    it('whitespace-only refStr returns empty', () => {
      expect(parseRefs('   ')).toEqual([]);
    });
  });
});

describe('parseStatusPorcelainZ', () => {
  it('returns nothing for empty output', () => {
    expect(parseStatusPorcelainZ('')).toEqual([]);
  });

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
  it('should return empty array for empty input', () => {
    expect(parseBranches('')).toEqual([]);
  });

  it('should parse current branch', () => {
    const raw = '*refs/heads/main\x00abc1234\x00refs/remotes/origin/main\x00ahead 2, behind 1';
    const result = parseBranches(raw);

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('main');
    expect(result[0].current).toBe(true);
    expect(result[0].hash).toBe('abc1234');
    expect(result[0].upstream).toBe('origin/main');
    expect(result[0].ahead).toBe(2);
    expect(result[0].behind).toBe(1);
  });

  // git's short names grow a prefix when they would be ambiguous; the full
  // ref keeps the real name either way.
  it('keeps a local branch really named heads/x', () => {
    const result = parseBranches(' refs/heads/heads/test\x00abc1234\x00\x00');
    expect(result[0].name).toBe('heads/test');
  });

  it('names a remote branch without remotes/ when a local branch shares its name', () => {
    const raw = ' refs/heads/origin/foo\x00h\x00\x00\n refs/remotes/origin/foo\x00h\x00\x00';
    const result = parseBranches(raw, ['origin']);
    expect(result.map(b => [b.name, b.remote])).toEqual([['origin/foo', undefined], ['origin/foo', 'origin']]);
  });

  it('keeps heads/ in a remote branch name', () => {
    const result = parseBranches(' refs/remotes/origin/heads/test\x00abc1234\x00\x00');
    expect(result[0].name).toBe('origin/heads/test');
  });

  it('names a local upstream by its branch name', () => {
    const result = parseBranches(' refs/heads/feat\x00h\x00refs/heads/main\x00');
    expect(result[0].upstream).toBe('main');
  });

  it('should parse non-current branch', () => {
    const raw = ' refs/heads/feature\x00def5678\x00\x00';
    const result = parseBranches(raw);

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('feature');
    expect(result[0].current).toBe(false);
    expect(result[0].ahead).toBe(0);
    expect(result[0].behind).toBe(0);
  });

  it('flags upstreamGone when the tracked remote branch was deleted', () => {
    // git keeps the upstream config after the remote branch is deleted and
    // reports the track field as "gone".
    const raw = '*refs/heads/feature\x00abc1234\x00refs/remotes/origin/feature\x00gone';
    const result = parseBranches(raw);

    expect(result).toHaveLength(1);
    expect(result[0].upstream).toBe('origin/feature');
    expect(result[0].upstreamGone).toBe(true);
  });

  it('does not flag upstreamGone for a normally tracked branch', () => {
    const raw = '*refs/heads/main\x00abc1234\x00refs/remotes/origin/main\x00ahead 1';
    const result = parseBranches(raw);

    expect(result[0].upstreamGone).toBeFalsy();
  });

  describe('edge cases', () => {
    it('parses only-ahead and only-behind correctly', () => {
      const onlyAhead = parseBranches('*refs/heads/main\x00h\x00refs/remotes/origin/main\x00ahead 3');
      expect(onlyAhead[0].ahead).toBe(3);
      expect(onlyAhead[0].behind).toBe(0);

      const onlyBehind = parseBranches(' refs/heads/feat\x00h\x00refs/remotes/origin/feat\x00behind 5');
      expect(onlyBehind[0].ahead).toBe(0);
      expect(onlyBehind[0].behind).toBe(5);
    });

    it('drops entries whose name is empty', () => {
      const raw = ' \x00\x00\x00\n refs/heads/main\x00h\x00\x00';
      const result = parseBranches(raw);
      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('main');
    });

    it('treats empty upstream field as undefined', () => {
      const raw = ' refs/heads/feat\x00h\x00\x00';
      expect(parseBranches(raw)[0].upstream).toBeUndefined();
    });
  });

  describe('defensive fallbacks', () => {
    it('handles a line with only a name (other fields undefined)', () => {
      const raw = ' refs/heads/lonely';
      const result = parseBranches(raw);
      expect(result[0].name).toBe('lonely');
      expect(result[0].hash).toBe('');
      expect(result[0].upstream).toBeUndefined();
      expect(result[0].ahead).toBe(0);
      expect(result[0].behind).toBe(0);
    });
  });
});

describe('parseTags', () => {
  it('should return empty array for empty input', () => {
    expect(parseTags('')).toEqual([]);
  });

  it('should parse lightweight tag', () => {
    const raw = 'v1.0\x00abc1234\x00commit\x00\x00\x01\x02\x03';
    const result = parseTags(raw);

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('v1.0');
    expect(result[0].isAnnotated).toBe(false);
    expect(result[0].message).toBeUndefined();
  });

  it('should parse annotated tag with subject only', () => {
    const raw = 'v2.0\x00def5678\x00tag\x00Release 2.0\x00\x01\x02\x03';
    const result = parseTags(raw);

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('v2.0');
    expect(result[0].isAnnotated).toBe(true);
    expect(result[0].message).toBe('Release 2.0');
  });

  it('should parse annotated tag with subject and body', () => {
    const raw = 'v3.0\x00aaa1111\x00tag\x00Release 3.0\x00Bug fixes\nPerformance improvements\x01\x02\x03';
    const result = parseTags(raw);

    expect(result).toHaveLength(1);
    expect(result[0].message).toBe('Release 3.0\n\nBug fixes\nPerformance improvements');
  });

  it('should parse multiple tags', () => {
    const raw = 'v1.0\x00abc1234\x00commit\x00\x00\x01\x02\x03v2.0\x00def5678\x00tag\x00Release 2.0\x00\x01\x02\x03';
    const result = parseTags(raw);

    expect(result).toHaveLength(2);
    expect(result[0].name).toBe('v1.0');
    expect(result[1].name).toBe('v2.0');
  });

  describe('edge cases', () => {
    it('annotated tag with body but no subject becomes undefined message', () => {
      // body-only is treated like no subject → no message
      const raw = 'v1\x00h\x00tag\x00\x00body only\x01\x02\x03';
      expect(parseTags(raw)[0].message).toBeUndefined();
    });
  });

  describe('annotated tag edge cases', () => {
    it('handles a tag line with no fields beyond name', () => {
      const raw = 'v1';
      const result = parseTags(raw);
      expect(result[0].name).toBe('v1');
      expect(result[0].hash).toBe('');
      expect(result[0].isAnnotated).toBe(false);
    });
  });
});

describe('parseRemotes', () => {
  it('should return empty array for empty input', () => {
    expect(parseRemotes('')).toEqual([]);
  });

  it('should parse remote with fetch and push', () => {
    const raw = 'origin\thttps://github.com/user/repo.git (fetch)\norigin\thttps://github.com/user/repo.git (push)';
    const result = parseRemotes(raw);

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('origin');
    expect(result[0].fetchUrl).toBe('https://github.com/user/repo.git');
    expect(result[0].pushUrl).toBe('https://github.com/user/repo.git');
  });

  it('should parse multiple remotes', () => {
    const raw = [
      'origin\thttps://github.com/user/repo.git (fetch)',
      'origin\thttps://github.com/user/repo.git (push)',
      'upstream\thttps://github.com/org/repo.git (fetch)',
      'upstream\thttps://github.com/org/repo.git (push)',
    ].join('\n');
    const result = parseRemotes(raw);

    expect(result).toHaveLength(2);
    expect(result[0].name).toBe('origin');
    expect(result[1].name).toBe('upstream');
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
  it('should return empty array for empty input', () => {
    expect(parseStashList('')).toEqual([]);
  });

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
    it('returns index 0 when refStr lacks the stash@{N} pattern', () => {
      const raw = 'malformed\x00msg\x00date\x00\x00';
      expect(parseStashList(raw)[0].index).toBe(0);
    });

    it('parentHash and hash are undefined when omitted', () => {
      const raw = 'stash@{0}\x00msg\x00date';
      const result = parseStashList(raw);
      expect(result[0].parentHash).toBeUndefined();
      expect(result[0].hash).toBeUndefined();
    });
  });

  describe('defensive fallbacks', () => {
    it('handles a line with all fields missing except refStr', () => {
      const raw = 'stash@{0}';
      const result = parseStashList(raw);
      expect(result[0].index).toBe(0);
      expect(result[0].message).toBe('');
      expect(result[0].date).toBe('');
      expect(result[0].parentHash).toBeUndefined();
      expect(result[0].hash).toBeUndefined();
    });
  });
});

describe('parseDiff', () => {
  it('should return empty array for empty input', () => {
    expect(parseDiff('')).toEqual([]);
  });

  it('should parse a simple diff', () => {
    const raw = `diff --git a/src/app.ts b/src/app.ts
index abc123..def456 100644
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,3 +1,4 @@
 line1
-old line
+new line
+added line
 line3`;

    const result = parseDiff(raw);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('src/app.ts');
    expect(result[0].isBinary).toBe(false);
    expect(result[0].hunks).toHaveLength(1);
    expect(result[0].hunks[0].lines).toHaveLength(5);

    const lines = result[0].hunks[0].lines;
    expect(lines[0].type).toBe('context');
    expect(lines[1].type).toBe('delete');
    expect(lines[2].type).toBe('add');
    expect(lines[3].type).toBe('add');
    expect(lines[4].type).toBe('context');
  });

  it('keeps the hunks of a text file whose lines mention "Binary files"', () => {
    const raw = `diff --git a/notes.md b/notes.md
index 1111111..2222222 100644
--- a/notes.md
+++ b/notes.md
@@ -1 +1 @@
-old
+Binary files a/x and b/x differ`;
    const result = parseDiff(raw);
    expect(result[0].isBinary).toBe(false);
    expect(result[0].hunks).toHaveLength(1);
  });

  it('should parse binary file diff', () => {
    const raw = `diff --git a/image.png b/image.png
Binary files a/image.png and b/image.png differ`;

    const result = parseDiff(raw);
    expect(result).toHaveLength(1);
    expect(result[0].isBinary).toBe(true);
    expect(result[0].isImage).toBe(true);
  });

  it('should parse quoted path with octal escape (non-ASCII filename)', () => {
    // git quotes paths with non-ASCII chars and emits octal escapes. The
    // Korean filename "한글.txt" comes back as "\355\225\234\352\270\200.txt"
    // when wrapped in quotes. parseDiff must unescape it.
    const raw = [
      'diff --git "a/\\355\\225\\234\\352\\270\\200.txt" "b/\\355\\225\\234\\352\\270\\200.txt"',
      '--- "a/\\355\\225\\234\\352\\270\\200.txt"',
      '+++ "b/\\355\\225\\234\\352\\270\\200.txt"',
      '@@ -1 +1 @@',
      '-old',
      '+new',
    ].join('\n');
    const result = parseDiff(raw);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('한글.txt');
  });

  it('parses unquoted path containing spaces', () => {
    // git does not quote paths that contain only spaces (no other special chars).
    // The header looks like "a/my file.txt b/my file.txt" — the regex must split
    // on the " b/" boundary, not the first whitespace.
    const raw = [
      'diff --git a/my file.txt b/my file.txt',
      '@@ -1 +1 @@',
      '-x',
      '+y',
    ].join('\n');
    const result = parseDiff(raw);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('my file.txt');
  });

  it('parses unquoted path whose name contains a "b/" substring', () => {
    const raw = [
      'diff --git a/src/b/util.ts b/src/b/util.ts',
      '@@ -1 +1 @@',
      '-x',
      '+y',
    ].join('\n');
    const result = parseDiff(raw);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('src/b/util.ts');
  });

  it('should parse quoted path with backslash escape', () => {
    const raw = [
      'diff --git "a/with\\ttab.txt" "b/with\\ttab.txt"',
      '@@ -1 +1 @@',
      '-x',
      '+y',
    ].join('\n');
    const result = parseDiff(raw);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('with\ttab.txt');
  });

  it('falls back to file param when header lacks a/b prefix', () => {
    // Some git config flags (`diff.noprefix=true`) strip the `a/` `b/`
    // prefixes from the diff header. parseDiff should still recover the
    // filename via the explicit `file` argument.
    const raw = `diff --git foo.ts foo.ts
--- foo.ts
+++ foo.ts
@@ -1 +1 @@
-x
+y`;
    const result = parseDiff(raw, 'foo.ts');
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('foo.ts');
  });

  it('resolves prefix-less (--no-prefix) paths from the +++ line', () => {
    // `git diff --no-prefix` emits no a//b/ prefix; the +++ line carries the
    // real path, so it should be used rather than falling back to "unknown".
    const raw = `diff --git foo.ts foo.ts
--- foo.ts
+++ foo.ts
@@ -1 +1 @@
-x
+y`;
    const result = parseDiff(raw);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('foo.ts');
  });

  it('falls back to "unknown" when there is no usable path anywhere', () => {
    // No a//b/ prefix and no +++/--- lines (mode-only style header).
    const raw = `diff --git foo.ts foo.ts
old mode 100644
new mode 100755`;
    const result = parseDiff(raw);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('unknown');
  });

  it('should parse multiple file diffs', () => {
    const raw = `diff --git a/file1.ts b/file1.ts
--- a/file1.ts
+++ b/file1.ts
@@ -1,2 +1,2 @@
-old
+new
diff --git a/file2.ts b/file2.ts
--- a/file2.ts
+++ b/file2.ts
@@ -1,2 +1,2 @@
-foo
+bar`;

    const result = parseDiff(raw);
    expect(result).toHaveLength(2);
    expect(result[0].file).toBe('file1.ts');
    expect(result[1].file).toBe('file2.ts');
  });

  describe('edge cases', () => {
    it('hunk header without explicit oldLines/newLines defaults to 1', () => {
      const raw = `diff --git a/f.ts b/f.ts
@@ -1 +1 @@
-x
+y`;
      const result = parseDiff(raw);
      expect(result[0].hunks[0].oldLines).toBe(1);
      expect(result[0].hunks[0].newLines).toBe(1);
    });

    it('keeps an explicit count of 0 for the empty side of an added or deleted file', () => {
      const added = parseDiff('diff --git a/f b/f\n--- /dev/null\n+++ b/f\n@@ -0,0 +1,2 @@\n+a\n+b\n');
      expect(added[0].hunks[0]).toMatchObject({ oldStart: 0, oldLines: 0, newStart: 1, newLines: 2 });
      const deleted = parseDiff('diff --git a/f b/f\n--- a/f\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n');
      expect(deleted[0].hunks[0]).toMatchObject({ oldStart: 1, oldLines: 2, newStart: 0, newLines: 0 });
    });

    it('non-image binary diff sets isImage=false', () => {
      const raw = `diff --git a/blob.bin b/blob.bin
Binary files a/blob.bin and b/blob.bin differ`;
      const result = parseDiff(raw);
      expect(result[0].isBinary).toBe(true);
      expect(result[0].isImage).toBe(false);
    });

    it('content lines before a hunk header are skipped (no currentHunk)', () => {
      const raw = `diff --git a/f.ts b/f.ts
some preamble
+ orphan add
@@ -1 +1 @@
-x
+y`;
      const result = parseDiff(raw);
      expect(result[0].hunks).toHaveLength(1);
      // Orphan "+ orphan add" must not appear among the parsed lines.
      const contents = result[0].hunks[0].lines.map(l => l.content);
      expect(contents).not.toContain(' orphan add');
    });

    it('treats blank lines inside a hunk as context', () => {
      const raw = `diff --git a/f.ts b/f.ts
@@ -1,3 +1,3 @@
 a

 c`;
      const result = parseDiff(raw);
      const ctxLines = result[0].hunks[0].lines.filter(l => l.type === 'context');
      expect(ctxLines).toHaveLength(3);
      expect(ctxLines[1].content).toBe('');
    });

    it('image extensions are detected case-insensitively', () => {
      const raw = `diff --git a/Logo.PNG b/Logo.PNG
Binary files a/Logo.PNG and b/Logo.PNG differ`;
      expect(parseDiff(raw)[0].isImage).toBe(true);
    });
  });

  describe('hunk header without context tail', () => {
    it('hunk header with no trailing context comment still parses lines', () => {
      const raw = `diff --git a/f.ts b/f.ts
@@ -10,2 +10,2 @@
 ctx
-old
+new`;
      const result = parseDiff(raw);
      expect(result[0].hunks).toHaveLength(1);
      expect(result[0].hunks[0].oldStart).toBe(10);
      expect(result[0].hunks[0].newStart).toBe(10);
    });

    it('hunk header missing whole new range falls back to defaults', () => {
      // Malformed: should still bail out (no hunkMatch) — produces empty hunks
      const raw = `diff --git a/f.ts b/f.ts
not a hunk
+line`;
      const result = parseDiff(raw);
      expect(result[0].hunks).toEqual([]);
    });

    it('resolves an unquoted path containing the " b/" substring via the +++ line', () => {
      // A directory literally named "weird b" makes the diff --git header
      // ambiguous (a/weird b/x.txt b/weird b/x.txt). The +++ line is the
      // unambiguous source of the post-image path.
      const raw = `diff --git a/weird b/x.txt b/weird b/x.txt
index e69de29..0cfbf08 100644
--- a/weird b/x.txt
+++ b/weird b/x.txt
@@ -0,0 +1 @@
+content`;
      const result = parseDiff(raw);
      expect(result[0].file).toBe('weird b/x.txt');
    });

    it('resolves a deleted file path from the --- line when +++ is /dev/null', () => {
      const raw = `diff --git a/weird b/x.txt b/weird b/x.txt
deleted file mode 100644
index 0cfbf08..0000000
--- a/weird b/x.txt
+++ /dev/null
@@ -1 +0,0 @@
-content`;
      const result = parseDiff(raw);
      expect(result[0].file).toBe('weird b/x.txt');
    });

    it('does not append a phantom context line for the trailing newline', () => {
      // git diff output ends with a newline; splitting on '\n' yields a final
      // empty string. That artifact must not become a context line in the last
      // hunk (which would also bump the trailing line numbers by one).
      const raw = `diff --git a/f.ts b/f.ts
@@ -1,2 +1,2 @@
 ctx
-old
+new
`;
      const result = parseDiff(raw);
      const lines = result[0].hunks[0].lines;
      expect(lines).toHaveLength(3); // ctx, -old, +new — no trailing empty
      const last = lines[lines.length - 1];
      expect(last.type).toBe('add');
      expect(last.content).toBe('new');
      expect(last.newLineNumber).toBe(2);
    });
  });

  describe('git path unescaping edge cases', () => {
    it('decodes \\n, \\r, \\\\ and \\" escape forms in quoted paths', () => {
      const raw = [
        'diff --git "a/has\\nnewline.txt" "b/has\\nnewline.txt"',
        '@@ -1 +1 @@',
        '-x',
        '+y',
      ].join('\n');
      expect(parseDiff(raw)[0].file).toBe('has\nnewline.txt');

      const raw2 = [
        'diff --git "a/back\\\\slash.txt" "b/back\\\\slash.txt"',
        '@@ -1 +1 @@',
        '-x',
        '+y',
      ].join('\n');
      expect(parseDiff(raw2)[0].file).toBe('back\\slash.txt');

      const raw3 = [
        'diff --git "a/has\\rreturn.txt" "b/has\\rreturn.txt"',
        '@@ -1 +1 @@',
        '-x',
        '+y',
      ].join('\n');
      expect(parseDiff(raw3)[0].file).toBe('has\rreturn.txt');

      const raw4 = [
        'diff --git "a/quoted\\".txt" "b/quoted\\".txt"',
        '@@ -1 +1 @@',
        '-x',
        '+y',
      ].join('\n');
      expect(parseDiff(raw4)[0].file).toBe('quoted".txt');
    });

    it('falls through unknown escape sequences to the literal character', () => {
      // \b is not in the recognised switch — should yield the literal "b".
      const raw = [
        'diff --git "a/foo\\bbar.txt" "b/foo\\bbar.txt"',
        '@@ -1 +1 @@',
        '-x',
        '+y',
      ].join('\n');
      expect(parseDiff(raw)[0].file).toBe('foobbar.txt');
    });
  });
});

describe('parseWorktreeList', () => {
  it('should return empty array for empty input', () => {
    expect(parseWorktreeList('')).toEqual([]);
    expect(parseWorktreeList('   ')).toEqual([]);
  });

  it('should parse a main worktree', () => {
    const raw = 'worktree /home/user/project\nHEAD abc123\nbranch refs/heads/main\n';
    const result = parseWorktreeList(raw);
    expect(result).toHaveLength(1);
    expect(result[0].path).toBe('/home/user/project');
    expect(result[0].hash).toBe('abc123');
    expect(result[0].branch).toBe('main');
    expect(result[0].isMain).toBe(true);
    expect(result[0].detached).toBe(false);
    expect(result[0].locked).toBe(false);
  });

  it('should parse multiple worktrees', () => {
    const raw =
      'worktree /home/user/project\nHEAD abc123\nbranch refs/heads/main\n\n' +
      'worktree /home/user/project-feat\nHEAD def456\nbranch refs/heads/feat/login\n';
    const result = parseWorktreeList(raw);
    expect(result).toHaveLength(2);
    expect(result[0].isMain).toBe(true);
    expect(result[0].branch).toBe('main');
    expect(result[1].isMain).toBe(false);
    expect(result[1].branch).toBe('feat/login');
  });

  it('reads the NUL-separated form of -z', () => {
    const raw = 'worktree /p\0HEAD abc123\0branch refs/heads/main\0\0' +
      'worktree /tmp/line\nbreak\0HEAD def456\0detached\0\0';
    const result = parseWorktreeList(raw, '\0');
    expect(result.map(w => [w.path, w.isMain, w.detached])).toEqual([['/p', true, false], ['/tmp/line\nbreak', false, true]]);
  });

  it('should parse detached worktree', () => {
    const raw = 'worktree /home/user/project\nHEAD abc123\nbranch refs/heads/main\n\n' +
      'worktree /tmp/wt\nHEAD 789abc\ndetached\n';
    const result = parseWorktreeList(raw);
    expect(result[1].detached).toBe(true);
    expect(result[1].branch).toBe('');
  });

  it('should parse locked and prunable states', () => {
    const raw = 'worktree /home/user/project\nHEAD abc123\nbranch refs/heads/main\n\n' +
      'worktree /tmp/wt\nHEAD 789abc\nbranch refs/heads/test\nlocked\nprunable\n';
    const result = parseWorktreeList(raw);
    expect(result[1].locked).toBe(true);
    expect(result[1].prunable).toBe(true);
  });

  describe('edge cases', () => {
    it('skips blocks without a worktree path', () => {
      const raw = 'worktree /repo/main\nHEAD h\nbranch refs/heads/main\n\n\nHEAD h2\nbranch refs/heads/other\n';
      const result = parseWorktreeList(raw);
      expect(result).toHaveLength(1);
      expect(result[0].path).toBe('/repo/main');
    });

    it('handles "locked <reason>" and "prunable <reason>" prefixed forms', () => {
      const raw = 'worktree /repo/main\nHEAD h0\nbranch refs/heads/main\n\n' +
        'worktree /tmp/wt\nHEAD h1\nbranch refs/heads/x\nlocked because reasons\nprunable old worktree\n';
      const result = parseWorktreeList(raw);
      expect(result[1].locked).toBe(true);
      expect(result[1].prunable).toBe(true);
    });
  });
});

describe('parseLfsFiles', () => {
  it('should return empty array for empty input', () => {
    expect(parseLfsFiles('')).toEqual([]);
    expect(parseLfsFiles('   ')).toEqual([]);
  });

  it('should parse files with * delimiter (downloaded)', () => {
    const raw = '7fa22a8f5f * banner.png\n5f70bf18a0 * data.bin\n';
    const result = parseLfsFiles(raw);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ oid: '7fa22a8f5f', path: 'banner.png' });
    expect(result[1]).toEqual({ oid: '5f70bf18a0', path: 'data.bin' });
  });

  it('should parse files with - delimiter (not downloaded)', () => {
    const raw = '7fa22a8f5f - banner.png\n5f70bf18a0 - data.bin\n';
    const result = parseLfsFiles(raw);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ oid: '7fa22a8f5f', path: 'banner.png' });
    expect(result[1]).toEqual({ oid: '5f70bf18a0', path: 'data.bin' });
  });

  it('should parse files with mixed delimiters', () => {
    const raw = '7fa22a8f5f * banner.png\n5f70bf18a0 - data.bin\n';
    const result = parseLfsFiles(raw);
    expect(result).toHaveLength(2);
    expect(result[0].path).toBe('banner.png');
    expect(result[1].path).toBe('data.bin');
  });

  it('should parse files in subdirectories', () => {
    const raw = 'abc123 * assets/images/logo.png\n';
    const result = parseLfsFiles(raw);
    expect(result).toHaveLength(1);
    expect(result[0].path).toBe('assets/images/logo.png');
  });

  it('should handle file names with spaces', () => {
    const raw = 'abc123 * my file.png\n';
    const result = parseLfsFiles(raw);
    expect(result).toHaveLength(1);
    expect(result[0].path).toBe('my file.png');
  });

  describe('defensive fallbacks', () => {
    it('handles lines without the recognized delimiter (single token)', () => {
      const raw = 'just-a-single-line';
      const result = parseLfsFiles(raw);
      expect(result[0]).toEqual({ oid: 'just-a-single-line', path: '' });
    });
  });
});

describe('parseLfsLocks', () => {
  it('should return empty array for empty input', () => {
    expect(parseLfsLocks('')).toEqual([]);
    expect(parseLfsLocks('   ')).toEqual([]);
  });

  it('should parse a single lock', () => {
    const raw = 'assets/logo.png\tuser1\tID:12345\n';
    const result = parseLfsLocks(raw);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ path: 'assets/logo.png', owner: 'user1', id: 'ID:12345' });
  });

  it('should parse multiple locks', () => {
    const raw = 'logo.png\talice\tID:1\nbanner.png\tbob\tID:2\n';
    const result = parseLfsLocks(raw);
    expect(result).toHaveLength(2);
    expect(result[0].owner).toBe('alice');
    expect(result[1].owner).toBe('bob');
  });

  describe('defensive fallbacks', () => {
    it('handles lines missing some tab-separated fields', () => {
      const raw = 'path-only';
      const result = parseLfsLocks(raw);
      expect(result[0]).toEqual({ path: 'path-only', owner: '', id: '' });
    });

    it('handles lines with just path and owner (no id)', () => {
      const raw = 'logo.png\talice';
      const result = parseLfsLocks(raw);
      expect(result[0]).toEqual({ path: 'logo.png', owner: 'alice', id: '' });
    });
  });
});

describe('splitUpstreamRef', () => {
  it('splits remote from a simple branch', () => {
    expect(splitUpstreamRef('origin/main')).toEqual({ remote: 'origin', branch: 'main' });
  });

  it('keeps slashes in the branch portion (only the first segment is the remote)', () => {
    expect(splitUpstreamRef('origin/feature/login')).toEqual({ remote: 'origin', branch: 'feature/login' });
  });

  it('handles a custom remote name', () => {
    expect(splitUpstreamRef('upstream/release/2.0')).toEqual({ remote: 'upstream', branch: 'release/2.0' });
  });

  it('matches a remote whose name contains a slash (longest known remote wins)', () => {
    expect(splitUpstreamRef('team/fork/feat/x', ['team', 'team/fork'])).toEqual({ remote: 'team/fork', branch: 'feat/x' });
    expect(splitUpstreamRef('team/main', ['team', 'team/fork'])).toEqual({ remote: 'team', branch: 'main' });
  });

  it('returns no remote for a name without a slash', () => {
    expect(splitUpstreamRef('main')).toEqual({ remote: '', branch: 'main' });
  });
});

describe('parseBranches remote resolution', () => {
  it('resolves a remote whose name contains a slash from the full refname', () => {
    const raw = ' refs/remotes/team/fork/feat/x\x00abc1234\x00\x00';
    expect(parseBranches(raw, ['origin', 'team/fork'])[0].remote).toBe('team/fork');
  });

  it("names the symbolic <remote>/HEAD just '<remote>', as git does, and attributes it to its remote", () => {
    const raw = ' refs/remotes/origin/HEAD\x00abc1234\x00\x00';
    expect(parseBranches(raw, ['origin'])[0]).toMatchObject({ name: 'origin', remote: 'origin' });
  });
});


describe('parseBisectCulprit', () => {
  const sha = '61541357f2ac844f31b68c27aa92d805b37fad80';
  const log = (line: string) =>
    `# bad: [${sha}] introduce bug\ngit bisect bad ${sha}\n${line}\n`;

  it('reads the culprit from the git < 2.56 log line', () => {
    expect(parseBisectCulprit(log(`# first bad commit: [${sha}] introduce bug`)))
      .toEqual({ sha, subject: 'introduce bug' });
  });

  it("reads the culprit from the git >= 2.56 log line, which quotes the term ('bad')", () => {
    expect(parseBisectCulprit(log(`# first 'bad' commit: [${sha}] introduce bug`)))
      .toEqual({ sha, subject: 'introduce bug' });
  });

  it('reads the culprit under custom terms (--term-new)', () => {
    expect(parseBisectCulprit(log(`# first 'broken' commit: [${sha}] introduce bug`)))
      .toEqual({ sha, subject: 'introduce bug' });
  });

  it('returns null while the bisect is still running', () => {
    expect(parseBisectCulprit(`# bad: [${sha}] introduce bug\ngit bisect bad ${sha}\n`)).toBeNull();
  });
});

describe('deleteRemoteBranchTarget', () => {
  const local = (name: string, upstream?: string) => ({ name, upstream });
  const remote = (full: string, r: string) => ({ name: full, remote: r });

  it('takes the upstream while it exists, on its own remote and name', () => {
    expect(deleteRemoteBranchTarget('feat', [local('feat', 'my/fork/old'), remote('my/fork/old', 'my/fork')], ['origin', 'my/fork']))
      .toEqual({ remote: 'my/fork', branch: 'old' });
  });

  it('falls back to a same-named branch on the remote that has it, origin first', () => {
    expect(deleteRemoteBranchTarget('feat', [local('feat'), remote('upstream/feat', 'upstream')], ['origin', 'upstream']))
      .toEqual({ remote: 'upstream', branch: 'feat' });
    expect(deleteRemoteBranchTarget('feat', [local('feat', 'gone/feat'), remote('upstream/feat', 'upstream'), remote('origin/feat', 'origin')], ['upstream', 'origin']))
      .toEqual({ remote: 'origin', branch: 'feat' });
  });

  it('finds nothing when no remote has the branch', () => {
    expect(deleteRemoteBranchTarget('feat', [local('feat')], ['origin'])).toBeNull();
  });
});
