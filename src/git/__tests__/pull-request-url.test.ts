import { describe, it, expect } from 'vitest';
import { pullRequestUrl } from '../pull-request-url';

describe('pullRequestUrl', () => {
  it.each([
    ['git@github.com:o/r.git', 'https://github.com/o/r/pull/new/feat/%231'],
    ['https://gitlab.com/g/s/r.git', 'https://gitlab.com/g/s/r/-/merge_requests/new?merge_request%5Bsource_branch%5D=feat%2F%231'],
    ['git@codeberg.org:o/r.git', 'https://codeberg.org/o/r/compare/feat/%231'],
    ['git@gitee.com:o/r.git', 'https://gitee.com/o/r/pull/new/o:feat/%231...o:main'],
    ['git@bitbucket.org:o/r.git', 'https://bitbucket.org/o/r/pull-requests/new?source=feat%2F%231'],
    ['ssh://git@bitbucket.corp.com:7999/PROJ/r.git', 'https://bitbucket.corp.com/projects/PROJ/repos/r/pull-requests?create&sourceBranch=refs%2Fheads%2Ffeat%2F%231'],
    ['git@ssh.dev.azure.com:v3/org/proj/r', 'https://dev.azure.com/org/proj/_git/r/pullrequestcreate?sourceRef=feat%2F%231'],
  ])('%s', (remote, url) => {
    expect(pullRequestUrl(remote, 'feat/#1', 'main')).toBe(url);
  });

  it('goes by repoLinkHosts for a host it does not know', () => {
    const remote = 'git@git.corp.com:o/r.git';
    expect(pullRequestUrl(remote, 'feat', 'main')).toBeNull();
    expect(pullRequestUrl(remote, 'feat', 'main', { 'git.corp.com': 'github' })).toBe('https://git.corp.com/o/r/pull/new/feat');
    expect(pullRequestUrl('/srv/r.git', 'feat', 'main')).toBeNull();
  });
});
