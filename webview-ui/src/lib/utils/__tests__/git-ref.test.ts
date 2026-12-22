import { describe, it, expect } from 'vitest';
import { validateGitRefName, isCommitHash, shortenRef } from '../git-ref';

describe('isCommitHash', () => {
  it('accepts 7-64 hex char strings (SHA-1 and SHA-256)', () => {
    expect(isCommitHash('abc1234')).toBe(true);
    expect(isCommitHash('a'.repeat(40))).toBe(true);
    expect(isCommitHash('a'.repeat(64))).toBe(true);
    expect(isCommitHash('DEADBEEF')).toBe(true);
  });
  it('rejects branch names and too-short/long or non-hex strings', () => {
    expect(isCommitHash('main')).toBe(false);
    expect(isCommitHash('abc123')).toBe(false); // 6 chars
    expect(isCommitHash('a'.repeat(65))).toBe(false);
    expect(isCommitHash('feature/xyz1234')).toBe(false);
  });
});

describe('shortenRef', () => {
  it('abbreviates a full SHA-1 or SHA-256 hash to 7 chars', () => {
    expect(shortenRef('0123456789abcdef0123456789abcdef01234567')).toBe('0123456');
    expect(shortenRef('0123456789abcdef'.repeat(4))).toBe('0123456');
  });
  it('shows a full ref by its short name', () => {
    expect(shortenRef('refs/heads/feat')).toBe('feat');
    expect(shortenRef('refs/remotes/origin/feat')).toBe('origin/feat');
    expect(shortenRef('refs/tags/v1')).toBe('v1');
  });
  it('leaves branch names and short refs untouched', () => {
    expect(shortenRef('main')).toBe('main');
    expect(shortenRef('abc1234')).toBe('abc1234'); // not a full 40-char hash
  });
});

describe('validateGitRefName', () => {
  it('accepts normal branch names, with dots and slashes', () => {
    for (const name of ['main', 'feature/login', 'release-2024.01', 'user/jane/wip', 'v1.2.3', 'feature/v1.0.0']) {
      expect(validateGitRefName(name), name).toBeNull();
    }
  });

  it('refuses what git refuses, saying why', () => {
    const refused = {
      'gitRef.empty': [''],
      'gitRef.atOnly': ['@'],
      'gitRef.whitespaceOrControl': ['foo bar', 'foo\tbar', 'foo\nbar', 'foo\x00bar', 'foo\x7fbar'],
      'gitRef.forbiddenChars': ['foo^bar', 'foo~bar', 'foo:bar', 'foo?bar', 'foo*bar', 'foo[bar', 'foo\\bar'],
      'gitRef.forbiddenSequence': ['foo..bar', 'foo@{bar'],
      'gitRef.badStart': ['-foo', '.foo', '/foo', 'foo/.bar'],
      'gitRef.badEnd': ['foo.', 'foo/', 'foo.lock', 'foo//bar', 'foo.lock/bar'],
    };
    for (const [reason, names] of Object.entries(refused)) {
      for (const name of names) expect(validateGitRefName(name), JSON.stringify(name)).toBe(reason);
    }
  });
});
