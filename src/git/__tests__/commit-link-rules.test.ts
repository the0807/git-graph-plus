import { describe, it, expect } from 'vitest';
import {
  parseRemoteHost,
  remoteUrlToRepositoryWebUrl,
  buildBuiltinRules,
  compileForgeHosts,
  resolveCommitLinkRules,
  webSourceUrl,
  type LinkRule,
} from '../commit-link-rules';

describe('parseRemoteHost', () => {
  it('reads every URL form of a remote, with or without .git and a user', () => {
    for (const url of [
      'git@github.com:owner/repo.git', 'github.com:owner/repo.git', 'ssh://git@github.com/owner/repo.git',
      'https://github.com/owner/repo.git', 'https://github.com/owner/repo',
    ]) {
      expect(parseRemoteHost(url), url).toEqual({ host: 'github.com', owner: 'owner', repo: 'repo', webOrigin: 'https://github.com' });
    }
  });
  it('does not mistake an ssh:// port for a path segment', () => {
    expect(parseRemoteHost('ssh://git@gitlab.example.com:2222/group/proj.git')).toEqual({
      host: 'gitlab.example.com', owner: 'group', repo: 'proj', webOrigin: 'https://gitlab.example.com', sshPort: '2222',
    });
  });
  it('goes by the address in the config, unless only git can read it', () => {
    const fetchUrl = 'git@gitlab-ssh.example.com:my/project.git';
    expect(webSourceUrl({ fetchUrl })).toBe(fetchUrl);
    expect(webSourceUrl({ fetchUrl, configuredUrl: 'git@gitlab.example.com:my/project.git' })).toBe('git@gitlab.example.com:my/project.git');
    expect(webSourceUrl({ fetchUrl: 'https://github.com/acme/widgets', configuredUrl: 'gh:acme/widgets' })).toBe('https://github.com/acme/widgets');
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

  it('opens the web host for the ssh-over-443 hosts', () => {
    expect(remoteUrlToRepositoryWebUrl('ssh://git@ssh.github.com:443/o/r.git')).toBe('https://github.com/o/r');
    expect(remoteUrlToRepositoryWebUrl('ssh://git@altssh.gitlab.com:443/g/s/r.git')).toBe('https://gitlab.com/g/s/r');
    expect(remoteUrlToRepositoryWebUrl('ssh://git@altssh.bitbucket.org:443/o/r.git')).toBe('https://bitbucket.org/o/r');
  });

  it('converts every form of an Azure DevOps remote', () => {
    for (const url of [
      'https://org@dev.azure.com/org/My%20Proj/_git/repo', 'git@ssh.dev.azure.com:v3/org/My%20Proj/repo',
      'ssh://git@ssh.dev.azure.com/v3/org/My%20Proj/repo', 'org@vs-ssh.visualstudio.com:v3/org/My%20Proj/repo',
    ]) {
      expect(remoteUrlToRepositoryWebUrl(url), url).toBe('https://dev.azure.com/org/My%20Proj/_git/repo');
    }
    expect(remoteUrlToRepositoryWebUrl('https://org.visualstudio.com/DefaultCollection/proj/_git/repo'))
      .toBe('https://org.visualstudio.com/DefaultCollection/proj/_git/repo');
  });

  it('converts Bitbucket Server remotes, known by their URL, their name or repoLinkHosts', () => {
    const page = 'https://git.corp.com/projects/PROJ/repos/app';
    expect(remoteUrlToRepositoryWebUrl('https://git.corp.com/scm/PROJ/app.git')).toBe(page);
    expect(remoteUrlToRepositoryWebUrl('ssh://git@git.corp.com:7999/PROJ/app.git')).toBe(page);
    expect(remoteUrlToRepositoryWebUrl('git@git.corp.com:PROJ/app.git', { 'git.corp.com': 'bitbucket' })).toBe(page);
    expect(remoteUrlToRepositoryWebUrl('ssh://git@bitbucket.corp.com/PROJ/app.git')).toBe('https://bitbucket.corp.com/projects/PROJ/repos/app');
  });

  it('keeps the port and context path of a Bitbucket Server, and opens personal repositories', () => {
    expect(remoteUrlToRepositoryWebUrl('http://git.corp.com:7990/bitbucket/scm/proj/app.git'))
      .toBe('http://git.corp.com:7990/bitbucket/projects/proj/repos/app');
    expect(remoteUrlToRepositoryWebUrl('ssh://git@git.corp.com:7999/~jane/app.git')).toBe('https://git.corp.com/users/jane/repos/app');
  });

  it('does not take a group called scm on a known forge for a Bitbucket Server', () => {
    expect(remoteUrlToRepositoryWebUrl('https://gitlab.com/scm/tools/app.git')).toBe('https://gitlab.com/scm/tools/app');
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
  it('links to pull requests on Bitbucket Cloud, which has no issues', () => {
    expect(buildBuiltinRules('git@bitbucket.org:team/repo.git')).toEqual<LinkRule[]>([
      { pattern: '#(\\d+)', url: 'https://bitbucket.org/team/repo/pull-requests/$1' },
    ]);
  });
  it('links to pull requests on a Bitbucket Server', () => {
    expect(buildBuiltinRules('ssh://git@git.corp.com:7999/PROJ/app.git')).toEqual<LinkRule[]>([
      { pattern: '#(\\d+)', url: 'https://git.corp.com/projects/PROJ/repos/app/pull-requests/$1' },
    ]);
  });
  it('keeps the Cloud paths for bitbucket.org even when repoLinkHosts lists it', () => {
    expect(buildBuiltinRules('git@bitbucket.org:team/repo.git', compileForgeHosts({ 'bitbucket.org': 'bitbucket' }))).toEqual<LinkRule[]>([
      { pattern: '#(\\d+)', url: 'https://bitbucket.org/team/repo/pull-requests/$1' },
    ]);
  });
  it('builds issue + pull request rules for Gitea and Forgejo', () => {
    const rules = (base: string): LinkRule[] => [
      { pattern: '!(\\d+)', url: `${base}/pulls/$1` },
      { pattern: '#(\\d+)', url: `${base}/issues/$1` },
    ];
    for (const host of ['codeberg.org', 'gitea.com', 'gitea.corp.com', 'forgejo.corp.com']) {
      expect(buildBuiltinRules(`git@${host}:o/r.git`), host).toEqual(rules(`https://${host}/o/r`));
    }
    expect(buildBuiltinRules('https://git.corp.com/o/r.git', compileForgeHosts({ 'git.corp.com': 'gitea' })))
      .toEqual(rules('https://git.corp.com/o/r'));
  });
  it('builds pull request + issue rules for Gitee, whose issues have letters in their number', () => {
    const rules = buildBuiltinRules('git@gitee.com:o/r.git');
    expect(rules).toEqual<LinkRule[]>([
      { pattern: '!(\\d+)', url: 'https://gitee.com/o/r/pulls/$1' },
      { pattern: '#(I[0-9A-Z]{4,})\\b', url: 'https://gitee.com/o/r/issues/$1' },
    ]);
    const issue = new RegExp(rules[1].pattern);
    expect(issue.exec('fix #I5ABC1: crash')?.[1]).toBe('I5ABC1');
    expect(issue.test('see #Interface and #123')).toBe(false);
  });
  it('builds work item + pull request rules for Azure DevOps', () => {
    const rules = (project: string, repo: string): LinkRule[] => [
      { pattern: '!(\\d+)', url: `${project}/_git/${repo}/pullrequest/$1` },
      { pattern: '\\bMerged PR (\\d+)', url: `${project}/_git/${repo}/pullrequest/$1` },
      { pattern: '#(\\d+)', url: `${project}/_workitems/edit/$1` },
    ];
    for (const url of ['https://dev.azure.com/org/proj/_git/repo', 'git@ssh.dev.azure.com:v3/org/proj/repo']) {
      expect(buildBuiltinRules(url), url).toEqual(rules('https://dev.azure.com/org/proj', 'repo'));
    }
    expect(buildBuiltinRules('https://org.visualstudio.com/proj/_git/repo')).toEqual(rules('https://org.visualstudio.com/proj', 'repo'));
  });
  it('reads the project from the repository name where an Azure DevOps URL leaves it out', () => {
    expect(buildBuiltinRules('https://dev.azure.com/org/_git/proj')).toContainEqual(
      { pattern: '#(\\d+)', url: 'https://dev.azure.com/org/proj/_workitems/edit/$1' },
    );
    expect(buildBuiltinRules('https://org.visualstudio.com/_git/proj')).toContainEqual(
      { pattern: '#(\\d+)', url: 'https://org.visualstudio.com/proj/_workitems/edit/$1' },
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
    expect(compileForgeHosts({ ' Lab.Corp.com ': 'gitlab', 'a.com': 'github', 'b.com': 'gitea', 'c.com': 1, 'd.com': 'svn', 'e.com': 'azure' }))
      .toEqual(new Map([['lab.corp.com', 'gitlab'], ['a.com', 'github'], ['b.com', 'gitea']]));
    expect(compileForgeHosts(null).size).toBe(0);
    expect(compileForgeHosts(['x']).size).toBe(0);
    expect(compileForgeHosts('x').size).toBe(0);
  });
});
