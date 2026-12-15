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
