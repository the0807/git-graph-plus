// Splitting `<remote>/<branch>` names. Imported by the webview too, so this
// module must stay free of vscode and Node imports.

/** Split a remote branch name like "origin/feature/x" into its remote and
 *  branch; the branch part may itself contain slashes. Remote names may too,
 *  so the longest of `remoteNames` that prefixes the name wins; with none
 *  matching (or none given) the first path segment is taken as the remote. */
export function splitUpstreamRef(upstream: string, remoteNames: readonly string[] = []): { remote: string; branch: string } {
  let remote = '';
  for (const r of remoteNames) {
    if (upstream.startsWith(r + '/') && r.length > remote.length) remote = r;
  }
  if (!remote) {
    const slash = upstream.indexOf('/');
    if (slash <= 0) return { remote: '', branch: upstream };
    remote = upstream.slice(0, slash);
  }
  return { remote, branch: upstream.slice(remote.length + 1) };
}

/** The remote and branch that local branch `branch` tracks; null when it has no
 *  upstream, or a branch of this repository as one. */
export function trackedOnRemote(
  branch: { upstream?: string; upstreamIsLocal?: boolean } | null | undefined,
  remoteNames: readonly string[],
): { remote: string; branch: string } | null {
  return branch?.upstream && !branch.upstreamIsLocal ? splitUpstreamRef(branch.upstream, remoteNames) : null;
}

/** The remote that stands for the repository where none is named: `preferred`
 *  (`checkout.defaultRemote`) while there is one of that name, else `origin`,
 *  else the first one. Null without remotes. */
export function mainRemote(remoteNames: readonly string[], preferred?: string | null): string | null {
  if (preferred && remoteNames.includes(preferred)) return preferred;
  return remoteNames.includes('origin') ? 'origin' : remoteNames[0] ?? null;
}

/** What deleteRemoteBranchTarget needs of a branch (BranchInfo fits). */
interface BranchLike { name: string; remote?: string; upstream?: string; upstreamIsLocal?: boolean }

/**
 * The remote branch "also delete the remote branch" removes for local branch
 * `name`: the one of the same name, on its upstream's remote when that has
 * one, else on `origin`, else on the first remote that does. An upstream of
 * another name is left alone: it may be a branch others track too, such as
 * `origin/develop`. Null when there is none. Shared by the delete modal, which offers the
 * option only when this finds one, and the handler that deletes it.
 */
export function deleteRemoteBranchTarget(
  name: string,
  branches: readonly BranchLike[],
  remoteNames: readonly string[],
): { remote: string; branch: string } | null {
  const exists = (full: string) => branches.some(b => b.remote !== undefined && b.name === full);
  const local = branches.find(b => b.remote === undefined && b.name === name);
  const tracked = trackedOnRemote(local, remoteNames);
  const remote = mainRemote(remoteNames.filter(r => exists(`${r}/${name}`)), tracked?.remote);
  return remote ? { remote, branch: name } : null;
}
