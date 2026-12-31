import { fullMessage } from './commit-message';
import { splitUpstreamRef } from './upstream-ref';
import { fileStatus } from './file-status';
import type { ChangedFile, Commit, Ref, SignatureStatus, BranchInfo, TagInfo, RemoteInfo, StashEntry, WorktreeInfo, LfsFile, LfsLock } from './types';
import { HEADS_PREFIX, REMOTES_PREFIX } from './ref-names';

/** What gpg, gpgsm and ssh-keygen say once they have checked a signature. The
 *  first two begin their lines with their name; git doesn't translate the last. */
const CHECKED = /^gpg(sm)?2?(\.exe)?:|^Could not verify signature|^Signature verification failed/im;

/** Map git's `%G?` code to our own: `G` = valid signature → good; `N` = no
 *  signature → none; `B` = doesn't match the commit, `R` = by a revoked key →
 *  bad; everything else (`U` unknown validity, `X` expired sig, `Y` expired key,
 *  `E` cannot check) → unverified. Undefined for an empty code.
 *
 *  git says `B` as well when ssh-keygen is missing or too old to check any, which
 *  must not look as if someone had changed the commit: it is bad only if the
 *  `report` (`%GG`) has a verdict. */
export function mapSignatureStatus(code: string, report: string): SignatureStatus | undefined {
  switch (code.trim()) {
    case '': return undefined;
    case 'G': return 'good';
    case 'N': return 'none';
    case 'R': return 'bad';
    case 'B': return CHECKED.test(report) ? 'bad' : 'unverified';
    default: return 'unverified';
  }
}

// 3-byte sentinel for record boundaries. A single \x01 can be embedded in
// commit subjects/bodies and tag messages by any contributor (`git commit -m`
// preserves arbitrary unicode), which would split one record into two phantom
// records. Three control bytes in a row are effectively impossible to type
// and never appear in normal git output, so this is collision-free.
const RECORD_SEP = '\x01\x02\x03';
const FIELD_SEP = '\x00';

export function parseLog(raw: string, remoteNames?: string[]): Commit[] {
  if (!raw.trim()) {
    return [];
  }

  const records = raw.split(RECORD_SEP).filter((r) => r.trim());
  return records.map(r => parseCommitRecord(r, remoteNames));
}

function parseCommitRecord(record: string, remoteNames?: string[]): Commit {
  const fields = record.split(FIELD_SEP);

  const hash = fields[0]?.trim() ?? '';
  const abbreviatedHash = fields[1] ?? '';
  const authorName = fields[2] ?? '';
  const authorEmail = fields[3] ?? '';
  const authorDate = fields[4] ?? '';
  const committerName = fields[5] ?? '';
  const committerEmail = fields[6] ?? '';
  const committerDate = fields[7] ?? '';
  const subject = fields[8] ?? '';
  const parentStr = fields[9] ?? '';
  const refStr = fields[10]?.trim() ?? '';
  const body = (fields[11] ?? '').trim();

  const parents = parentStr.trim() ? parentStr.trim().split(' ') : [];
  const refs = refStr ? parseRefs(refStr, remoteNames) : [];

  const commit: Commit = {
    hash,
    abbreviatedHash,
    author: { name: authorName, email: authorEmail, date: authorDate },
    committer: { name: committerName, email: committerEmail, date: committerDate },
    subject,
    body,
    parents,
    refs,
  };

  return commit;
}

/**
 * Parse a `%D` decoration list. Callers run `git log --decorate=full`, so refs
 * arrive as full names (`refs/heads/x`, `refs/remotes/origin/x`,
 * `tag: refs/tags/v1`) and a local branch is told apart from a remote one by
 * its namespace, not by guessing from its first path segment: with short
 * names a local `origin/x`, or `feat/login` next to a remote called `feat`,
 * read as remote branches. Short names (no `refs/` prefix) are still accepted
 * and fall back to that guess.
 */
export function parseRefs(refStr: string, remoteNames?: string[]): Ref[] {
  if (!refStr.trim()) {
    return [];
  }

  const knownRemotes = remoteNames ?? [];
  const knownSet = new Set(knownRemotes);

  // `refs/remotes/<remote>/<branch>`: remote names may contain '/', so prefer
  // the longest known remote that prefixes the rest; else the first segment.
  const remoteRef = (rest: string): Ref => {
    const { remote, branch } = splitUpstreamRef(rest, knownRemotes);
    return { type: 'remote-branch', name: branch, remote };
  };

  const refs: Ref[] = [];
  // git joins %D entries with ", ". A ref name may hold a comma (`feat,x`)
  // but never a space, so only the comma-space pair separates entries.
  for (const raw of refStr.split(', ')) {
    const refName = raw.trim();
    // Shallow-clone / replace-object markers, not refs.
    if (!refName || refName === 'grafted' || refName === 'replaced') continue;
    // HEAD -> main
    if (refName.startsWith('HEAD -> ')) {
      refs.push({ type: 'head', name: refName.slice('HEAD -> '.length).replace(/^refs\/heads\//, '') });
      continue;
    }
    // HEAD (detached)
    if (refName === 'HEAD') {
      refs.push({ type: 'head', name: 'HEAD' });
      continue;
    }
    // stash ref
    if (refName === 'refs/stash' || refName === 'stash') {
      refs.push({ type: 'stash', name: 'stash' });
      continue;
    }
    // tag: v1.0
    if (refName.startsWith('tag: ')) {
      refs.push({ type: 'tag', name: refName.slice('tag: '.length).replace(/^refs\/tags\//, '') });
      continue;
    }
    if (refName.startsWith(HEADS_PREFIX)) {
      refs.push({ type: 'branch', name: refName.slice(HEADS_PREFIX.length) });
      continue;
    }
    if (refName.startsWith(REMOTES_PREFIX)) {
      refs.push(remoteRef(refName.slice(REMOTES_PREFIX.length)));
      continue;
    }
    // Short name: remote branch only if a known remote name prefixes it.
    if (refName.includes('/')) {
      const { remote, branch } = splitUpstreamRef(refName, knownRemotes);
      if (knownSet.has(remote)) {
        refs.push({ type: 'remote-branch', name: branch, remote });
        continue;
      }
    }
    // local branch (e.g. feat/login)
    refs.push({ type: 'branch', name: refName });
  }
  return refs;
}

/** One entry of `git status --porcelain -z`: index (x) and work-tree (y)
 *  state letters, the path, and for renames/copies the original path. */
export interface StatusEntry { x: string; y: string; path: string; origPath?: string }

/**
 * Parse `git status --porcelain -z`. NUL-separated records keep every path
 * byte-exact: the newline form quotes paths with quotes or control characters
 * and writes renames as `old -> new`, which broke on names containing ` -> `.
 * In -z form a rename is `XY new\0old\0`.
 */
export function parseStatusPorcelainZ(raw: string): StatusEntry[] {
  const parts = raw.split('\0');
  const entries: StatusEntry[] = [];
  for (let i = 0; i < parts.length; i++) {
    const rec = parts[i];
    if (rec.length < 4) continue;
    const x = rec[0], y = rec[1];
    const entry: StatusEntry = { x, y, path: rec.slice(3) };
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') entry.origPath = parts[++i];
    entries.push(entry);
  }
  return entries;
}

/**
 * Status entries as the staged and unstaged file lists: one source for the
 * Uncommitted row's counts and the details panel's lists, so they can't
 * disagree. An untracked entry with a trailing slash is a nested git
 * repository that isn't a submodule (git won't descend into it): it is
 * listed once, without the slash, as status 'N'.
 */
export function splitStatus(entries: StatusEntry[]): { staged: ChangedFile[]; unstaged: ChangedFile[] } {
  const staged: ChangedFile[] = [];
  const unstaged: ChangedFile[] = [];
  for (const { x, y, path: entryPath } of entries) {
    let path = entryPath;
    const isNestedRepo = x === '?' && y === '?' && path.endsWith('/');
    if (isNestedRepo) path = path.slice(0, -1);
    if (x !== ' ' && x !== '?') staged.push({ path, status: fileStatus(x) });
    if (y !== ' ' && y !== '?') unstaged.push({ path, status: fileStatus(y) });
    if (x === '?' && y === '?') unstaged.push({ path, status: isNestedRepo ? 'N' : 'U' });
  }
  return { staged, unstaged };
}

/**
 * splitStatus() as one list, the staged files first and marked so. A file with
 * both kinds of changes is in it twice. A new file counts as added, tracked or
 * not, and a renamed one says from where.
 */
export function uncommittedFiles(entries: readonly StatusEntry[]): ChangedFile[] {
  const side = (staged: boolean) => entries.flatMap((entry): ChangedFile[] => {
    const lists = splitStatus([entry]);
    const letter = staged ? entry.x : entry.y;
    const renamed = letter === 'R' || letter === 'C' ? { oldPath: entry.origPath } : {};
    return (staged ? lists.staged : lists.unstaged).map(({ path, status }) =>
      ({ path, status: letter === '?' && status === 'U' ? 'A' : status, staged, ...renamed }));
  });
  return [...side(true), ...side(false)];
}

/**
 * A branch's display name from its full ref: `refs/heads/x` -> `x`,
 * `refs/remotes/origin/x` -> `origin/x`. The symbolic `refs/remotes/<remote>/HEAD`
 * is named just `<remote>`, as git's own short name has it. Anything else
 * (a ref outside these namespaces) is returned unchanged.
 */
export function shortBranchName(fullRef: string): string {
  if (fullRef.startsWith(HEADS_PREFIX)) return fullRef.slice(HEADS_PREFIX.length);
  if (fullRef.startsWith(REMOTES_PREFIX)) {
    const rest = fullRef.slice(REMOTES_PREFIX.length);
    return rest.endsWith('/HEAD') ? rest.slice(0, -'/HEAD'.length) : rest;
  }
  return fullRef;
}

/** Parse `for-each-ref` lines in the format GitService.branches() asks for:
 *  `%(HEAD)%(refname)\0%(objectname:short)\0%(upstream)\0%(upstream:track,nobracket)\0%(push:remotename)\0%(symref)\0%(push)`. */
export function parseBranches(raw: string, remoteNames?: readonly string[]): BranchInfo[] {
  if (!raw.trim()) {
    return [];
  }

  // The full refs that a `<remote>/HEAD` points to, and the local ones of that name.
  const defaults = new Set<string>();
  const branches = raw.trim().split('\n').filter(Boolean).map((line): (BranchInfo & { ref: string }) | null => {
    const current = line.startsWith('*');
    const rest = current ? line.substring(1) : line;
    const fields = rest.split(FIELD_SEP);

    // Full ref names, not `%(refname:short)`: git makes a short name
    // unambiguous by prefixing it (`remotes/origin/x` when a local `origin/x`
    // exists), so it could neither be shown nor be told from a branch that is
    // really called `heads/x`.
    const fullRefname = fields[0]?.trim() ?? '';
    const hash = fields[1]?.trim() ?? '';
    const upstreamRef = fields[2]?.trim() ?? '';
    const upstream = shortBranchName(upstreamRef) || undefined;
    const upstreamIsLocal = upstreamRef.startsWith(HEADS_PREFIX);
    const trackStr = fields[3]?.trim() ?? '';
    const pushRemote = remoteNames?.find(name => name === fields[4]?.trim());

    let ahead = 0;
    let behind = 0;
    const aheadMatch = trackStr.match(/ahead (\d+)/);
    const behindMatch = trackStr.match(/behind (\d+)/);
    if (aheadMatch) { ahead = parseInt(aheadMatch[1], 10); }
    if (behindMatch) { behind = parseInt(behindMatch[1], 10); }
    // git reports "gone" when the upstream config still points at a remote
    // branch that no longer exists (e.g. after deleting the remote branch).
    const upstreamGone = trackStr === 'gone';

    const isRemote = fullRefname.startsWith(REMOTES_PREFIX);
    // The symbolic `refs/remotes/<remote>/HEAD` (the remote's default branch)
    // is not a branch: left out here, so no list shows a branch named `<remote>`.
    if (isRemote && fullRefname.endsWith('/HEAD')) {
      const target = fields[5]?.trim() ?? '';
      const remotePrefix = fullRefname.slice(0, -'HEAD'.length);
      if (target.startsWith(remotePrefix)) defaults.add(target).add(HEADS_PREFIX + target.slice(remotePrefix.length));
      return null;
    }
    const remote = isRemote ? splitUpstreamRef(fullRefname.slice(REMOTES_PREFIX.length), remoteNames).remote : undefined;
    const name = shortBranchName(fullRefname);
    const pushTarget = upstream && upstream !== `${pushRemote}/${name}` ? shortBranchName(fields[6]?.trim() ?? '') : '';

    return { ref: fullRefname, name, current, remote, upstream, ...(upstreamIsLocal && { upstreamIsLocal }), upstreamGone, pushRemote, ...(pushTarget && { pushTarget }), ahead, behind, hash };
  });
  return branches.flatMap(found => {
    if (!found?.name) return [];
    const { ref, ...branch } = found;
    return [defaults.has(ref) ? { ...branch, isDefault: true } : branch];
  });
}

export function parseTags(raw: string): TagInfo[] {
  if (!raw.trim()) {
    return [];
  }

  return raw.split(RECORD_SEP).filter(s => s.trim()).map((record) => {
    const fields = record.split(FIELD_SEP);
    const name = fields[0]?.trim() ?? '';
    const hash = fields[1]?.trim() ?? '';
    const objectType = fields[2]?.trim() ?? '';
    const subject = fields[3]?.trim() ?? '';
    const body = fields[4]?.trim() ?? '';

    const message = subject ? fullMessage({ subject, body }) : undefined;

    return {
      name,
      hash,
      message,
      isAnnotated: objectType === 'tag',
    };
  });
}

/** Each remote's address (the first, which git fetches from) in the output of
 *  `git config -z --get-regexp` for `remote.<name>.url`. */
export function parseConfiguredUrls(raw: string): Map<string, string> {
  const urls = new Map<string, string>();
  for (const entry of raw.split('\0')) {
    const [, name, url] = /^remote\.(.+)\.url\n(.*)$/s.exec(entry) ?? [];
    if (name && !urls.has(name)) urls.set(name, url);
  }
  return urls;
}

export function parseRemotes(raw: string): RemoteInfo[] {
  if (!raw.trim()) {
    return [];
  }

  const remoteMap = new Map<string, RemoteInfo>();

  raw.trim().split('\n').filter(Boolean).forEach((line) => {
    // `<name>\t<url> (fetch|push)`, and a partial clone's fetch line ends in
    // its filter (` [blob:none]`). The URL may hold spaces (a local path).
    const match = line.match(/^([^\t]+)\t(.+) \((fetch|push)\)(?: \[[^\]]*\])?$/);
    if (!match) { return; }

    const [, name, url, type] = match;
    if (!remoteMap.has(name)) {
      remoteMap.set(name, { name, fetchUrl: '', pushUrl: '' });
    }
    const remote = remoteMap.get(name)!;
    if (type === 'fetch') {
      remote.fetchUrl = url;
    } else {
      remote.pushUrl = url;
    }
  });

  return Array.from(remoteMap.values());
}

export function parseStashList(raw: string): StashEntry[] {
  if (!raw.trim()) {
    return [];
  }

  return raw.trim().split('\n').filter(Boolean).flatMap((line): StashEntry[] => {
    const fields = line.split(FIELD_SEP);
    const refStr = fields[0]?.trim() ?? '';
    const message = fields[1]?.trim() ?? '';
    const date = fields[2]?.trim() ?? '';

    const parents = fields[3]?.trim() ?? '';
    const parentHash = parents.split(' ')[0] || undefined;
    const hash = fields[4]?.trim();

    // A line without a readable selector or commit is left out rather than
    // taken for another stash.
    const indexMatch = refStr.match(/stash@\{(\d+)\}/);
    if (!indexMatch || !hash) return [];
    return [{ index: parseInt(indexMatch[1], 10), message, date, parentHash, hash }];
  });
}

/**
 * Parse `git worktree list --porcelain`: one attribute per line, a blank line
 * after each worktree. With `-z` (git 2.36+) every line ends in NUL instead,
 * so a path holding a newline stays whole: pass `'\0'` as `separator` then.
 */
export function parseWorktreeList(raw: string, separator: '\n' | '\0' = '\n'): WorktreeInfo[] {
  const worktrees: WorktreeInfo[] = [];
  let current: Omit<WorktreeInfo, 'isMain'> | null = null;
  const finish = () => {
    if (current?.path) worktrees.push({ ...current, isMain: worktrees.length === 0 });
    current = null;
  };

  for (const line of raw.split(separator)) {
    if (line.trim() === '') { finish(); continue; }
    current ??= { path: '', hash: '', branch: '', detached: false, locked: false, prunable: false };
    if (line.startsWith('worktree ')) {
      current.path = line.substring(9);
    } else if (line.startsWith('HEAD ')) {
      current.hash = line.substring(5);
    } else if (line.startsWith('branch ')) {
      // refs/heads/main -> main
      current.branch = line.substring(7).replace(/^refs\/heads\//, '');
    } else if (line === 'detached') {
      current.detached = true;
    } else if (line === 'locked' || line.startsWith('locked ')) {
      current.locked = true;
    } else if (line === 'prunable' || line.startsWith('prunable ')) {
      current.prunable = true;
    }
  }
  finish();
  return worktrees;
}

/**
 * Parse `git lfs ls-files`: `<oid> <*|-> <path>`. Split at the first marker
 * only, since the path may itself hold ` - ` or ` * `.
 */
export function parseLfsFiles(raw: string): LfsFile[] {
  if (!raw.trim()) { return []; }
  // A line that isn't `<oid> -|* <path>` is skipped: it would show as a row
  // with no file.
  return raw.split('\n').map(l => l.replace(/\r$/, '')).flatMap(line => {
    const m = /^(\S+) [-*] (.+)$/.exec(line);
    return m ? [{ oid: m[1], path: m[2] }] : [];
  });
}

/**
 * Parse `git lfs locks --json`: `[{ id, path, owner: { name }, ... }]`. The
 * text form pads columns and can't hold a tab in a path; JSON is the format
 * git-lfs keeps stable for scripts. Anything unexpected reads as no locks.
 */
export function parseLfsLocks(raw: string): LfsLock[] {
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  return data.flatMap((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { id, path, owner } = entry as { id?: unknown; path?: unknown; owner?: unknown };
    const name = typeof owner === 'object' && owner !== null ? (owner as { name?: unknown }).name : undefined;
    return str(path) ? [{ path: str(path), owner: str(name), id: str(id) }] : [];
  });
}
