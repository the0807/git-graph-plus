import { describe, it, expect } from 'vitest';
import {
  parseRemoteHost,
  remoteUrlToRepositoryWebUrl,
  buildBuiltinRules,
  compileForgeHosts,
  resolveCommitLinkRules,
  type LinkRule,
} from '../commit-link-rules';

describe('parseRemoteHost', () => {
  it('parses ssh shorthand', () => {
    expect(parseRemoteHost('git@github.com:owner/repo.git')).toEqual({
      host: 'github.com', owner: 'owner', repo: 'repo', webOrigin: 'https://github.com',
    });
  });
  it('parses https with .git', () => {
    expect(parseRemoteHost('https://github.com/owner/repo.git')).toEqual({
      host: 'github.com', owner: 'owner', repo: 'repo', webOrigin: 'https://github.com',
    });
  });
  it('parses https without .git', () => {
    expect(parseRemoteHost('https://gitlab.com/grp/proj')).toEqual({
      host: 'gitlab.com', owner: 'grp', repo: 'proj', webOrigin: 'https://gitlab.com',
    });
  });
  it('parses ssh:// url form', () => {
    expect(parseRemoteHost('ssh://git@github.com/owner/repo.git')).toEqual({
      host: 'github.com', owner: 'owner', repo: 'repo', webOrigin: 'https://github.com',
    });
  });
  it('does not mistake an ssh:// port for a path segment', () => {
    expect(parseRemoteHost('ssh://git@gitlab.example.com:2222/group/proj.git')).toEqual({
      host: 'gitlab.example.com', owner: 'group', repo: 'proj', webOrigin: 'https://gitlab.example.com',
    });
  });
  it('parses scp shorthand without a user', () => {
    expect(parseRemoteHost('github.com:owner/repo.git')).toEqual({
      host: 'github.com', owner: 'owner', repo: 'repo', webOrigin: 'https://github.com',
    });
  });

  it('takes neither a Windows path nor an insteadOf shorthand for a host', () => {
    for (const url of ['C:/Users/me/repo.git', 'C:\\repos\\x/y', './a.b:c/d', '/srv/a.b:c/d', 'gh:owner/repo']) {
      expect(parseRemoteHost(url)).toBeNull();
    }
  });

  it('returns null for malformed url', () => {
    expect(parseRemoteHost('not a url')).toBeNull();
    expect(parseRemoteHost('')).toBeNull();
  });
});

describe('remoteUrlToRepositoryWebUrl', () => {
  it('converts ssh shorthand to an https repository URL', () => {
    expect(remoteUrlToRepositoryWebUrl('git@github.com:owner/repo.git')).toBe('https://github.com/owner/repo');
  });

  it('converts https remote URLs and strips the trailing .git suffix', () => {
    expect(remoteUrlToRepositoryWebUrl('https://github.com/owner/repo.git')).toBe('https://github.com/owner/repo');
  });

  it('keeps nested owner/group paths', () => {
    expect(remoteUrlToRepositoryWebUrl('ssh://git@gitlab.com/group/subgroup/repo.git')).toBe('https://gitlab.com/group/subgroup/repo');
  });

  it('drops an ssh port, which is not the web port', () => {
    expect(remoteUrlToRepositoryWebUrl('ssh://git@gitlab.example.com:2222/group/sub/proj.git')).toBe('https://gitlab.example.com/group/sub/proj');
  });

  it('keeps the scheme and port of an http(s) remote', () => {
    expect(remoteUrlToRepositoryWebUrl('https://user:token@gitlab.example.com:8443/group/proj.git')).toBe('https://gitlab.example.com:8443/group/proj');
    expect(remoteUrlToRepositoryWebUrl('http://gitlab.example.com/group/proj.git')).toBe('http://gitlab.example.com/group/proj');
  });

  it('returns null for an unparseable remote URL', () => {
    expect(remoteUrlToRepositoryWebUrl('not a url')).toBeNull();
    expect(remoteUrlToRepositoryWebUrl(null)).toBeNull();
  });
});

describe('buildBuiltinRules', () => {
  it('builds only the github issue rule: GitHub has no merge requests to link !N to', () => {
    expect(buildBuiltinRules('git@github.com:owner/repo.git')).toEqual<LinkRule[]>([
      { pattern: '#(\\d+)', url: 'https://github.com/owner/repo/issues/$1' },
    ]);
  });
  it('builds gitlab issue + MR rules', () => {
    expect(buildBuiltinRules('https://gitlab.com/grp/proj.git')).toEqual<LinkRule[]>([
      { pattern: '!(\\d+)', url: 'https://gitlab.com/grp/proj/-/merge_requests/$1' },
      { pattern: '#(\\d+)', url: 'https://gitlab.com/grp/proj/-/issues/$1' },
    ]);
  });
  it('builds gitlab issue + MR rules for a self-hosted host named gitlab', () => {
    expect(buildBuiltinRules('git@gitlab.company.com:grp/sub/proj.git')).toEqual<LinkRule[]>([
      { pattern: '!(\\d+)', url: 'https://gitlab.company.com/grp/sub/proj/-/merge_requests/$1' },
      { pattern: '#(\\d+)', url: 'https://gitlab.company.com/grp/sub/proj/-/issues/$1' },
    ]);
    expect(buildBuiltinRules('https://code.GitLab.example.org/grp/proj.git')).toContainEqual(
      { pattern: '#(\\d+)', url: 'https://code.GitLab.example.org/grp/proj/-/issues/$1' },
    );
  });
  it('builds only the MR rule for a self-hosted host (! is GitLab-only)', () => {
    expect(buildBuiltinRules('git@git.company.com:owner/repo.git')).toEqual<LinkRule[]>([
      { pattern: '!(\\d+)', url: 'https://git.company.com/owner/repo/-/merge_requests/$1' },
    ]);
  });
  it('builds the issue rule for a host mapped in repoLinkHosts', () => {
    expect(buildBuiltinRules('git@lab.aaa.com:team/proj.git', compileForgeHosts({ 'Lab.AAA.com': 'gitlab' }))).toEqual<LinkRule[]>([
      { pattern: '!(\\d+)', url: 'https://lab.aaa.com/team/proj/-/merge_requests/$1' },
      { pattern: '#(\\d+)', url: 'https://lab.aaa.com/team/proj/-/issues/$1' },
    ]);
    expect(buildBuiltinRules('https://git.corp.com/o/r.git', compileForgeHosts({ 'git.corp.com': 'github' }))).toContainEqual(
      { pattern: '#(\\d+)', url: 'https://git.corp.com/o/r/issues/$1' },
    );
  });
  it('lets repoLinkHosts override the name-based guess', () => {
    expect(buildBuiltinRules('git@gitlab-mirror.corp.com:o/r.git', compileForgeHosts({ 'gitlab-mirror.corp.com': 'github' }))).toContainEqual(
      { pattern: '#(\\d+)', url: 'https://gitlab-mirror.corp.com/o/r/issues/$1' },
    );
  });
  it('returns empty for an unparseable remote', () => {
    expect(buildBuiltinRules('not a url')).toEqual([]);
  });
  it('returns empty for null remote', () => {
    expect(buildBuiltinRules(null)).toEqual([]);
  });
});

describe('resolveCommitLinkRules', () => {
  const custom = [{ pattern: '([A-Z]+-\\d+)', url: 'https://jira/browse/$1' }];

  it('puts custom rules before built-in rules', () => {
    const rules = resolveCommitLinkRules(custom, true, 'git@github.com:o/r.git');
    expect(rules).toEqual<LinkRule[]>([
      { pattern: '([A-Z]+-\\d+)', url: 'https://jira/browse/$1' },
      { pattern: '#(\\d+)', url: 'https://github.com/o/r/issues/$1' },
    ]);
  });
  it('omits built-in rules when autoDetect is false', () => {
    expect(resolveCommitLinkRules(custom, false, 'git@github.com:o/r.git')).toEqual(custom);
  });
  it('skips invalid custom entries', () => {
    const raw = [
      { pattern: '#(\\d+)', url: 'https://x/$1' },
      { pattern: '(', url: 'https://bad' },        // invalid regex
      { pattern: 123, url: 'https://y' },           // non-string pattern
      { nope: true },                               // wrong shape
    ];
    expect(resolveCommitLinkRules(raw, false, null)).toEqual([
      { pattern: '#(\\d+)', url: 'https://x/$1' },
    ]);
  });
  it('passes repoLinkHosts through to the built-in rules', () => {
    expect(resolveCommitLinkRules([], true, 'git@lab.aaa.com:t/p.git', { 'lab.aaa.com': 'gitlab' })).toContainEqual(
      { pattern: '#(\\d+)', url: 'https://lab.aaa.com/t/p/-/issues/$1' },
    );
  });
  it('returns empty for empty config and no remote', () => {
    expect(resolveCommitLinkRules([], true, null)).toEqual([]);
    expect(resolveCommitLinkRules(undefined, true, null)).toEqual([]);
  });
});

describe('compileForgeHosts', () => {
  it('lowercases hosts and skips unknown forges or bad shapes', () => {
    expect(compileForgeHosts({ ' Lab.Corp.com ': 'gitlab', 'a.com': 'github', 'b.com': 'gitea', 'c.com': 1 }))
      .toEqual(new Map([['lab.corp.com', 'gitlab'], ['a.com', 'github']]));
    expect(compileForgeHosts(null).size).toBe(0);
    expect(compileForgeHosts(['x']).size).toBe(0);
    expect(compileForgeHosts('x').size).toBe(0);
  });
});
