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
}

/** Which forge a self-hosted host runs, from `gitGraphPlus.repoLinkHosts`. */
type ForgeType = 'github' | 'gitlab';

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
    const webOrigin = scheme === 'http' || scheme === 'https'
      ? `${scheme}://${host}${proto[3] ? `:${proto[3]}` : ''}`
      : `https://${host}`;
    return { host, owner: proto[4], repo: proto[5], webOrigin };
  }

  // ssh shorthand: [user@]host:owner/repo(.git). Without a user, only a name
  // with a dot is taken for a host: `C:/repos/x` is a Windows path, and a bare
  // word is an ssh alias or an insteadOf shorthand (`gh:owner/repo`), not a
  // web server's name.
  const ssh = trimmed.match(/^(?:[^@\s/]+@(?=[^:/\s]+:)|(?=[^:/\s@\\]+\.[^:/\s@\\]+:))([^:/\s]+):(.+?)\/([^/\s]+?)(?:\.git)?\/?$/);
  if (ssh) return { host: ssh[1], owner: ssh[2], repo: ssh[3], webOrigin: `https://${ssh[1]}` };

  return null;
}

/**
 * Convert a git remote URL to the repository page that can be opened in a browser.
 */
export function remoteUrlToRepositoryWebUrl(remoteUrl: string | null): string | null {
  if (!remoteUrl) return null;
  const info = parseRemoteHost(remoteUrl);
  return info ? repositoryWebUrl(info) : null;
}

function repositoryWebUrl(info: RemoteInfo): string {
  return `${info.webOrigin}/${info.owner}/${info.repo}`;
}

/**
 * Validate `gitGraphPlus.repoLinkHosts` ({ host: "github" | "gitlab" }) into a
 * lowercase host -> forge map, skipping bad entries.
 */
export function compileForgeHosts(raw: unknown): Map<string, ForgeType> {
  const hosts = new Map<string, ForgeType>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return hosts;
  for (const [host, forge] of Object.entries(raw as Record<string, unknown>)) {
    const key = host.trim().toLowerCase();
    if (key && (forge === 'github' || forge === 'gitlab')) hosts.set(key, forge);
  }
  return hosts;
}

function detectForge(host: string, forgeHosts: Map<string, ForgeType>): ForgeType | null {
  const lower = host.toLowerCase();
  const configured = forgeHosts.get(lower);
  if (configured) return configured;
  if (lower === 'github.com') return 'github';
  if (lower.includes('gitlab')) return 'gitlab';
  return null;
}

/**
 * Built-in auto-link rules derived from the repo's remote.
 *
 * `!N` (merge request) is GitLab-only syntax, so an `!N` rule is generated for
 * any host that may be GitLab (an unknown host may be a self-hosted one), but
 * not for a known GitHub host, which has no merge requests. `#N` (issue) has a forge-specific
 * path, so it is only generated when the forge is known: github.com, a host
 * whose name contains "gitlab", or a host listed in `repoLinkHosts`.
 */
export function buildBuiltinRules(
  remoteUrl: string | null,
  forgeHosts: Map<string, ForgeType> = new Map(),
): LinkRule[] {
  if (!remoteUrl) return [];
  const info = parseRemoteHost(remoteUrl);
  if (!info) return [];
  const base = repositoryWebUrl(info);
  const forge = detectForge(info.host, forgeHosts);
  const rules: LinkRule[] = forge === 'github'
    ? []
    : [{ pattern: '!(\\d+)', url: `${base}/-/merge_requests/$1` }];
  if (forge === 'github') {
    // GitHub redirects /issues/N to the PR when N is a PR, so one rule covers both.
    rules.push({ pattern: '#(\\d+)', url: `${base}/issues/$1` });
  } else if (forge === 'gitlab') {
    // /-/issues/N exists on every GitLab version; instances that only serve
    // /-/work_items/N can override this with a custom commitMessageLinks rule.
    rules.push({ pattern: '#(\\d+)', url: `${base}/-/issues/$1` });
  }
  return rules;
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
