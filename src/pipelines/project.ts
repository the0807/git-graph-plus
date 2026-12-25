import { parseRemoteHost, remoteForge, remoteUrlToRepositoryWebUrl } from '../git/commit-link-rules';
import type { Project } from './types';

export const isGithubCloud = (host: string) => host === 'github.com' || host.endsWith('.ghe.com');

/** GitHub's API: its own host for github.com and *.ghe.com, a path on a
 *  GitHub Enterprise Server. */
function githubApiBase(host: string, webOrigin: string): string {
  if (isGithubCloud(host)) return `https://api.${host}`;
  return `${webOrigin}/api/v3`;
}

/** What a host can be. It ends up in a command for the user's terminal
 *  (`gh auth login --hostname`), so nothing a shell would read may pass. */
const SAFE_HOST = /^[a-z0-9][a-z0-9.-]*$/i;

/** The project of a remote whose forge has pipelines we can read, or null.
 *  `forgeHostsRaw` is `gitGraphPlus.repoLinkHosts`. */
export function projectFor(remoteUrl: string, forgeHostsRaw?: unknown): Project | null {
  const info = parseRemoteHost(remoteUrl);
  const forge = remoteForge(remoteUrl, forgeHostsRaw)?.forge;
  const webUrl = remoteUrlToRepositoryWebUrl(remoteUrl, forgeHostsRaw);
  if (!info || !webUrl || !SAFE_HOST.test(info.host) || (forge !== 'github' && forge !== 'gitlab')) return null;
  return {
    forge,
    host: new URL(info.webOrigin).host,
    apiBase: forge === 'github' ? githubApiBase(info.host.toLowerCase(), info.webOrigin) : `${info.webOrigin}/api/v4`,
    graphqlUrl: forge === 'github' && isGithubCloud(info.host.toLowerCase()) ? `https://api.${info.host.toLowerCase()}/graphql` : `${info.webOrigin}/api/graphql`,
    path: `${info.owner}/${info.repo}`,
    webUrl,
  };
}
