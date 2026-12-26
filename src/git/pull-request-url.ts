import { repositoryPage } from './commit-link-rules';

/** A branch name in a URL's path: its slashes stay. */
const inPath = (branch: string) => branch.split('/').map(encodeURIComponent).join('/');

/**
 * The page of the remote's host that creates a pull or merge request from
 * `branch`, or null when the host isn't known. Except on Gitee, whose address
 * names it (`defaultBranch`), the host picks the target itself.
 * `forgeHostsRaw` is `gitGraphPlus.repoLinkHosts`.
 */
export function pullRequestUrl(remoteUrl: string, branch: string, defaultBranch: string | null, forgeHostsRaw?: unknown): string | null {
  const page = repositoryPage(remoteUrl, forgeHostsRaw);
  if (!page) return null;
  const { url, owner } = page;
  const query = encodeURIComponent(branch);
  switch (page.forge) {
    case 'github':
      return `${url}/pull/new/${inPath(branch)}`;
    case 'gitlab':
      return `${url}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${query}`;
    case 'gitea':
      return `${url}/compare/${inPath(branch)}`;
    case 'gitee':
      return `${url}/pull/new/${owner}:${inPath(branch)}...${owner}:${inPath(defaultBranch ?? 'master')}`;
    case 'bitbucket-cloud':
      return `${url}/pull-requests/new?source=${query}`;
    case 'bitbucket':
      return `${url}/pull-requests?create&sourceBranch=${encodeURIComponent(`refs/heads/${branch}`)}`;
    case 'azure':
      return `${url}/pullrequestcreate?sourceRef=${query}`;
    case null:
      return null;
  }
}
