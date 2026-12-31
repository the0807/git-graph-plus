import type { RemoteInfo as GitRemoteInfo } from './types';

/** A commit-message pattern and the URL its matches link to. Shared with the
 *  webview, which imports it from here. */
export interface LinkRule {
  pattern: string;
  url: string;
}

interface RemoteInfo {
  host: string;
  owner: string;
  repo: string;
  /** Scheme + host (+ port) of the repository's web page, e.g. https://host:8443. */
  webOrigin: string;
  /** The port of an ssh:// remote that names one. */
  sshPort?: string;
}

/** The forges a self-hosted host can be mapped to in `gitGraphPlus.repoLinkHosts`. */
const SELF_HOSTED_FORGES = ['github', 'gitlab', 'gitea', 'bitbucket'] as const;
type SelfHostedForge = typeof SELF_HOSTED_FORGES[number];

/** What a host runs, which decides where its issues and pull requests are.
 *  Forgejo (Codeberg) has Gitea's paths; `bitbucket` is Bitbucket Server
 *  (Data Center), whose paths are not those of Bitbucket Cloud. */
type ForgeType = SelfHostedForge | 'bitbucket-cloud' | 'azure' | 'gitee';

/** The port Bitbucket Server takes ssh on unless set otherwise. */
const BITBUCKET_SERVER_SSH_PORT = '7999';

/** Hosts that only serve ssh (over port 443), and the web host they stand for. */
const SSH_ONLY_HOSTS: Readonly<Record<string, string>> = {
  'ssh.github.com': 'github.com',
  'altssh.gitlab.com': 'gitlab.com',
  'altssh.bitbucket.org': 'bitbucket.org',
};

/** Azure DevOps' ssh hosts, whose paths are `v3/org/project/repo`. */
const AZURE_SSH_HOSTS: readonly string[] = ['ssh.dev.azure.com', 'vs-ssh.visualstudio.com'];

/** The remote as its web server names it, for an ssh host that isn't one. */
function sshRemoteInfo(host: string, owner: string, repo: string, sshPort?: string): RemoteInfo {
  const lower = host.toLowerCase();
  if (AZURE_SSH_HOSTS.includes(lower)) {
    return { host: 'dev.azure.com', owner: `${owner.replace(/^v3\//, '')}/_git`, repo, webOrigin: 'https://dev.azure.com' };
  }
  const webHost = SSH_ONLY_HOSTS[lower] ?? host;
  return { host: webHost, owner, repo, webOrigin: `https://${webHost}`, ...(sshPort && { sshPort }) };
}

/**
 * The address of a remote to derive a web page from. git applies
 * `url.<base>.insteadOf`, which often swaps in an SSH-only host (#127), so the
 * one written in the config goes first, unless it is a shorthand that only
 * makes sense once rewritten (`gh:owner/repo`).
 */
export function webSourceUrl({ fetchUrl, configuredUrl }: Pick<GitRemoteInfo, 'fetchUrl' | 'configuredUrl'>): string {
  return configuredUrl && parseRemoteHost(configuredUrl) ? configuredUrl : fetchUrl;
}

/**
 * Parse a git remote URL (ssh shorthand, ssh:// or https://) into host + owner + repo.
 * Returns null when the URL is not in a recognized owner/repo form.
 */
export function parseRemoteHost(url: string): RemoteInfo | null {
  if (typeof url !== 'string' || url.length === 0) return null;
  const trimmed = url.trim();

  // scheme:// forms. Checked first: `ssh://git@host:2222/...` also looks like
  // scp shorthand and would otherwise take the port for the first path segment.
  const proto = trimmed.match(/^([a-z][a-z0-9+.-]*):\/\/(?:[^@/\s]+@)?([^:/\s]+)(?::(\d+))?\/(.+?)\/([^/\s]+?)(?:\.git)?\/?$/i);
  if (proto) {
    const scheme = proto[1].toLowerCase();
    const host = proto[2];
    // An http(s) remote is the web server itself, so keep its scheme and port.
    // Any other port (ssh, git) belongs to that protocol, not to the web UI.
    if (scheme !== 'http' && scheme !== 'https') return sshRemoteInfo(host, proto[4], proto[5], proto[3]);
    const webOrigin = `${scheme}://${host}${proto[3] ? `:${proto[3]}` : ''}`;
    return { host, owner: proto[4], repo: proto[5], webOrigin };
  }

  // ssh shorthand: [user@]host:owner/repo(.git). Without a user, only a name
  // with a dot is taken for a host: `C:/repos/x` is a Windows path, and a bare
  // word is an ssh alias or an insteadOf shorthand (`gh:owner/repo`), not a
  // web server's name.
  const ssh = trimmed.match(/^(?:[^@\s/]+@(?=[^:/\s]+:)|(?=[^:/\s@\\]+\.[^:/\s@\\]+:))([^:/\s]+):(.+?)\/([^/\s]+?)(?:\.git)?\/?$/);
  if (ssh) return sshRemoteInfo(ssh[1], ssh[2], ssh[3]);

  return null;
}

/**
 * Convert a git remote URL to the repository page that can be opened in a browser.
 * `forgeHostsRaw` is `gitGraphPlus.repoLinkHosts`.
 */
export function remoteUrlToRepositoryWebUrl(remoteUrl: string | null, forgeHostsRaw?: unknown): string | null {
  return remoteUrl ? repositoryPage(remoteUrl, forgeHostsRaw)?.url ?? null : null;
}

/** A remote's repository page, its owner, and the forge that serves it (null
 *  when not known); null when the URL names no web host. */
export function repositoryPage(remoteUrl: string, forgeHostsRaw?: unknown): { url: string; owner: string; forge: ForgeType | null } | null {
  const info = parseRemoteHost(remoteUrl);
  if (!info) return null;
  const forge = detectForge(info, compileForgeHosts(forgeHostsRaw));
  return { url: repositoryWebUrl(info, forge), owner: info.owner, forge };
}

/** Bitbucket Server's http(s) remotes: `[context path/]scm/PROJECT/repo`. */
const BITBUCKET_SERVER_OWNER = /^(?:(.+)\/)?scm\/([^/]+)$/;

function repositoryWebUrl(info: RemoteInfo, forge: ForgeType | null): string {
  if (forge === 'bitbucket') {
    const [, contextPath, project] = BITBUCKET_SERVER_OWNER.exec(info.owner) ?? [undefined, undefined, info.owner];
    const root = contextPath ? `${info.webOrigin}/${contextPath}` : info.webOrigin;
    // A personal repository's project is `~user`.
    const holder = project.startsWith('~') ? `users/${project.slice(1)}` : `projects/${project}`;
    return `${root}/${holder}/repos/${info.repo}`;
  }
  return `${info.webOrigin}/${info.owner}/${info.repo}`;
}

/**
 * Validate `gitGraphPlus.repoLinkHosts` ({ host: "github" | "gitlab" | "gitea" | "bitbucket" })
 * into a lowercase host -> forge map, skipping bad entries.
 */
export function compileForgeHosts(raw: unknown): Map<string, SelfHostedForge> {
  const hosts = new Map<string, SelfHostedForge>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return hosts;
  for (const [host, value] of Object.entries(raw as Record<string, unknown>)) {
    const key = host.trim().toLowerCase();
    const forge = SELF_HOSTED_FORGES.find(name => name === value);
    if (key && forge) hosts.set(key, forge);
  }
  return hosts;
}

function detectForge({ host, owner, sshPort }: RemoteInfo, forgeHosts: Map<string, SelfHostedForge>): ForgeType | null {
  const lower = host.toLowerCase();
  // Before the setting, where `bitbucket` means a server of one's own.
  if (lower === 'bitbucket.org') return 'bitbucket-cloud';
  const configured = forgeHosts.get(lower);
  if (configured) return configured;
  if (lower === 'github.com') return 'github';
  if (lower === 'gitee.com') return 'gitee';
  if (lower === 'dev.azure.com' || lower.endsWith('.visualstudio.com')) return 'azure';
  if (lower.includes('gitlab')) return 'gitlab';
  if (lower === 'codeberg.org' || lower.includes('gitea') || lower.includes('forgejo')) return 'gitea';
  if (lower.includes('bitbucket') || sshPort === BITBUCKET_SERVER_SSH_PORT || BITBUCKET_SERVER_OWNER.test(owner)) return 'bitbucket';
  return null;
}

/** A remote's host and the forge it runs, or null when either is unknown.
 *  `forgeHostsRaw` is `gitGraphPlus.repoLinkHosts`. */
export function remoteForge(remoteUrl: string, forgeHostsRaw?: unknown): { host: string; forge: ForgeType } | null {
  const info = parseRemoteHost(remoteUrl);
  const forge = info && detectForge(info, compileForgeHosts(forgeHostsRaw));
  return forge && { host: info.host.toLowerCase(), forge };
}

/** The page of an Azure DevOps project, which holds the work items. A
 *  repository named like its project has a URL without the project. */
function azureProjectUrl({ host, owner, repo, webOrigin }: RemoteInfo): string {
  const path = owner.split('/').filter(part => part !== '_git');
  const organizationOnly = host.toLowerCase() === 'dev.azure.com' ? path.length === 1 : path.length === 0;
  if (organizationOnly) path.push(repo);
  return [webOrigin, ...path].join('/');
}

/**
 * Built-in auto-link rules derived from the repo's remote.
 *
 * `#N` has a forge-specific path, so it is only linked when the forge is
 * known (`detectForge`). `!N` is a merge or pull request on the forges that
 * have that syntax; an unknown host may be a self-hosted GitLab, so it gets
 * GitLab's.
 */
export function buildBuiltinRules(
  remoteUrl: string | null,
  forgeHosts: Map<string, SelfHostedForge> = new Map(),
): LinkRule[] {
  if (!remoteUrl) return [];
  const info = parseRemoteHost(remoteUrl);
  if (!info) return [];
  const issue = (url: string): LinkRule => ({ pattern: '#(\\d+)', url });
  const request = (url: string): LinkRule => ({ pattern: '!(\\d+)', url });
  const forge = detectForge(info, forgeHosts);
  const base = repositoryWebUrl(info, forge);
  switch (forge) {
    case 'github':
      // GitHub redirects /issues/N to the PR when N is a PR, so one rule covers both.
      return [issue(`${base}/issues/$1`)];
    case 'gitlab':
      // /-/issues/N exists on every GitLab version; instances that only serve
      // /-/work_items/N can override this with a custom commitMessageLinks rule.
      return [request(`${base}/-/merge_requests/$1`), issue(`${base}/-/issues/$1`)];
    case 'gitea':
      return [request(`${base}/pulls/$1`), issue(`${base}/issues/$1`)];
    case 'gitee':
      // An issue number there is a code such as `I5ABC1`.
      return [request(`${base}/pulls/$1`), { pattern: '#(I[0-9A-Z]{4,})\\b', url: `${base}/issues/$1` }];
    case 'bitbucket':
    case 'bitbucket-cloud':
      // Neither has issues (Cloud dropped its tracker in August 2026); `#N` is
      // what merge commits write: "Merged in feat (pull request #12)".
      return [issue(`${base}/pull-requests/$1`)];
    case 'azure':
      return [
        request(`${base}/pullrequest/$1`),
        // The subject Azure DevOps gives the commit of a completed pull request.
        { pattern: '\\bMerged PR (\\d+)', url: `${base}/pullrequest/$1` },
        issue(`${azureProjectUrl(info)}/_workitems/edit/$1`),
      ];
    case null:
      return [request(`${base}/-/merge_requests/$1`)];
  }
}

/**
 * Validate + compile user custom rules (skipping bad entries, like
 * compileBranchColorRules), then append built-in rules when autoDetect is on.
 * Custom rules come first so a user can override the built-in `#N` behaviour.
 */
export function resolveCommitLinkRules(
  customRaw: unknown,
  autoDetect: boolean,
  remoteUrl: string | null,
  forgeHostsRaw?: unknown,
): LinkRule[] {
  const rules: LinkRule[] = [];
  if (Array.isArray(customRaw)) {
    for (const entry of customRaw) {
      if (!entry || typeof entry !== 'object') continue;
      const { pattern, url } = entry as Partial<LinkRule>;
      if (typeof pattern !== 'string' || typeof url !== 'string') continue;
      try {
        new RegExp(pattern); // validate; skip if it throws
      } catch {
        continue;
      }
      rules.push({ pattern, url });
    }
  }
  if (autoDetect) rules.push(...buildBuiltinRules(remoteUrl, compileForgeHosts(forgeHostsRaw)));
  return rules;
}
