import { fullMessage } from './commit-message';
import { splitUpstreamRef } from './upstream-ref';
import type { ChangedFile, Commit, Ref, SignatureStatus, BranchInfo, TagInfo, RemoteInfo, StashEntry, DiffData, DiffHunk, WorktreeInfo, LfsFile, LfsLock } from './types';
import { HEADS_PREFIX, REMOTES_PREFIX } from './ref-names';
import { isImagePath } from './image-types';

/** Map git's `%G?` signature verification code to our 3-state enum.
 *  `G` = valid signature → good; `N` = no signature → none; everything else
 *  (`B` bad, `U` unknown validity, `X` expired sig, `Y` expired key, `R`
 *  revoked key, `E` cannot check) collapses to unverified. Returns undefined
 *  for an empty code. */
export function mapSignatureStatus(code: string): SignatureStatus | undefined {
  const c = code.trim();
  if (!c) return undefined;
  switch (c) {
    case 'G': return 'good';
    case 'N': return 'none';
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
interface StatusEntry { x: string; y: string; path: string; origPath?: string }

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
    if (x !== ' ' && x !== '?') staged.push({ path, status: x });
    if (y !== ' ' && y !== '?') unstaged.push({ path, status: y });
    if (x === '?' && y === '?') unstaged.push({ path, status: isNestedRepo ? 'N' : 'U' });
  }
  return { staged, unstaged };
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
 *  `%(HEAD)%(refname)\0%(objectname:short)\0%(upstream)\0%(upstream:track,nobracket)`. */
export function parseBranches(raw: string, remoteNames?: readonly string[]): BranchInfo[] {
  if (!raw.trim()) {
    return [];
  }

  return raw.trim().split('\n').filter(Boolean).map((line): BranchInfo | null => {
    const current = line.startsWith('*');
    const rest = current ? line.substring(1) : line;
    const fields = rest.split(FIELD_SEP);

    // Full ref names, not `%(refname:short)`: git makes a short name
    // unambiguous by prefixing it (`remotes/origin/x` when a local `origin/x`
    // exists), so it could neither be shown nor be told from a branch that is
    // really called `heads/x`.
    const fullRefname = fields[0]?.trim() ?? '';
    const hash = fields[1]?.trim() ?? '';
    const upstream = shortBranchName(fields[2]?.trim() ?? '') || undefined;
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
    if (isRemote && fullRefname.endsWith('/HEAD')) return null;
    const remote = isRemote ? splitUpstreamRef(fullRefname.slice(REMOTES_PREFIX.length), remoteNames).remote : undefined;
    const name = shortBranchName(fullRefname);

    return { name, current, remote, upstream, upstreamGone, pushRemote, ahead, behind, hash };
  }).filter((b): b is BranchInfo => b !== null && b.name.length > 0);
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

export function parseDiff(raw: string): DiffData[] {
  if (!raw.trim()) {
    return [];
  }

  const results: DiffData[] = [];
  // Split by "diff --git" to get per-file diffs
  const fileDiffs = raw.split(/^diff --git /m).filter(Boolean);

  for (const fileDiff of fileDiffs) {
    const lines = fileDiff.split('\n');
    // Prefer the +++/--- header lines: they each carry the full path on their
    // own line, so they stay unambiguous even when the path contains spaces or
    // a literal " b/" substring that would mis-split the "diff --git" header.
    const bodyPaths = resolveDiffPathsFromBody(lines);
    let oldFile = bodyPaths.oldPath;
    let newFile = bodyPaths.newPath;
    let filePath = newFile ?? oldFile ?? '';
    const renamed = !filePath ? renamePathsFromBody(lines) : null;
    if (renamed) {
      oldFile = renamed.oldPath;
      newFile = renamed.newPath;
      filePath = newFile;
    }
    const samePath = !filePath ? symmetricHeaderPath(lines[0] ?? '') : null;
    if (samePath !== null) {
      oldFile = samePath;
      newFile = samePath;
      filePath = samePath;
    }
    if (!filePath) {
      // Fallback for diffs without +++/--- lines (e.g. pure mode/rename headers):
      // parse "a/path b/path" or quoted paths like "\"a/path\" \"b/path\"".
      const header = lines[0] ?? '';
      const quotedMatch = header.match(/^"?a\/(.+?)"?\s+"?b\/(.+?)"?\s*$/);
      if (quotedMatch) {
        // Unescape git's quoted path encoding (e.g. \t, \n, octal \NNN)
        oldFile = unescapeGitPath(quotedMatch[1]);
        newFile = unescapeGitPath(quotedMatch[2]);
        filePath = newFile;
      } else {
        const headerMatch = header.match(/a\/(.+?) b\/(.+)/);
        if (headerMatch) {
          oldFile = headerMatch[1];
          newFile = headerMatch[2];
          filePath = newFile;
        } else {
          filePath = 'unknown';
          oldFile = filePath;
          newFile = filePath;
        }
      }
    }

    // Binary only by git's own marker in the header (before the first hunk),
    // not by the words appearing anywhere: a text file that mentions
    // "Binary files" lost its hunks.
    const firstHunk = lines.findIndex(l => l.startsWith('@@'));
    const headerLines = firstHunk < 0 ? lines : lines.slice(0, firstHunk);
    const isBinary = headerLines.some(l => /^Binary files .* differ$/.test(l) || l === 'GIT binary patch');
    const isImage = isImagePath(filePath);

    if (isBinary) {
      const diff: DiffData = { file: filePath, hunks: [], isBinary: true, isImage };
      if (oldFile && oldFile !== filePath) diff.oldFile = oldFile;
      if (newFile && newFile !== filePath) diff.newFile = newFile;
      results.push(diff);
      continue;
    }

    const hunks: DiffHunk[] = [];
    let currentHunk: DiffHunk | null = null;
    let oldLineNum = 0;
    let newLineNum = 0;

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];

      // Hunk header: @@ -oldStart,oldLines +newStart,newLines @@
      // Most lines are content: test the prefix before the regex.
      const hunkMatch = line.startsWith('@@ ') ? line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)/) : null;
      if (hunkMatch) {
        const oldStart = parseInt(hunkMatch[1], 10) || 0;
        // A count left out means 1; an explicit 0 is an empty side (an added
        // or deleted file, `@@ -0,0 +1,3 @@`) and must stay 0.
        const oldLines = hunkMatch[2] === undefined ? 1 : parseInt(hunkMatch[2], 10);
        const newStart = parseInt(hunkMatch[3], 10) || 0;
        const newLines = hunkMatch[4] === undefined ? 1 : parseInt(hunkMatch[4], 10);

        currentHunk = {
          header: line,
          oldStart,
          oldLines,
          newStart,
          newLines,
          lines: [],
        };
        hunks.push(currentHunk);
        oldLineNum = oldStart;
        newLineNum = newStart;
        continue;
      }

      if (!currentHunk) { continue; }

      if (line.startsWith('+')) {
        currentHunk.lines.push({
          type: 'add',
          content: line.substring(1),
          newLineNumber: newLineNum,
        });
        newLineNum++;
      } else if (line.startsWith('-')) {
        currentHunk.lines.push({
          type: 'delete',
          content: line.substring(1),
          oldLineNumber: oldLineNum,
        });
        oldLineNum++;
      } else if (line.startsWith(' ') || (line === '' && i < lines.length - 1)) {
        // Context line. A blank context line may arrive as " " (git's normal
        // output) or, if trailing whitespace was stripped, as "". The final
        // empty string is always the trailing-newline artifact from split('\n'),
        // not real content — skip it (`i < lines.length - 1`) so it doesn't
        // become a phantom context line that also bumps the trailing line numbers.
        currentHunk.lines.push({
          type: 'context',
          content: line.startsWith(' ') ? line.substring(1) : line,
          oldLineNumber: oldLineNum,
          newLineNumber: newLineNum,
        });
        oldLineNum++;
        newLineNum++;
      } else if (line.startsWith('\\')) {
        // "\ No newline at end of file", about the line before it.
        const last = currentHunk.lines.at(-1);
        if (last) last.noNewline = true;
      }
    }

    const diff: DiffData = { file: filePath, hunks, isBinary: false, isImage };
    if (oldFile && oldFile !== filePath) diff.oldFile = oldFile;
    if (newFile && newFile !== filePath) diff.newFile = newFile;
    results.push(diff);
  }

  return results;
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
    const hash = fields[4]?.trim() || undefined;

    // Every action on a stash goes by its index: a line without a readable
    // selector is left out rather than taken as stash@{0}, another stash.
    const indexMatch = refStr.match(/stash@\{(\d+)\}/);
    if (!indexMatch) return [];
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

/** Resolve pre/post image paths from the +++/--- header lines of a single file
 *  diff. /dev/null is omitted so additions/deletions naturally have only one
 *  populated side. */
function resolveDiffPathsFromBody(lines: string[]): { oldPath?: string; newPath?: string } {
  let plusPath: string | null = null;
  let minusPath: string | null = null;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    // Stop at the first hunk: beyond it, content lines may legitimately start
    // with "+++ " / "--- " and must not be mistaken for header lines.
    if (line.startsWith('@@')) break;
    if (line.startsWith('+++ ')) plusPath = stripDiffPathPrefix(line.slice(4));
    else if (line.startsWith('--- ')) minusPath = stripDiffPathPrefix(line.slice(4));
  }
  return {
    oldPath: minusPath ?? undefined,
    newPath: plusPath ?? undefined,
  };
}

/** Strip the leading `a/` or `b/` from a +++/--- path, unescape git quoting,
 *  and map /dev/null (add/delete sentinel) to null. */
function stripDiffPathPrefix(raw: string): string | null {
  let s = raw.replace(/\r$/, '');
  if (s.startsWith('"')) {
    // Quoted form wraps the whole "b/path" (with \t, octal escapes, etc).
    s = unescapeGitPath(s);
  } else {
    // git only appends a "\t<timestamp>" tail in the unquoted form.
    const tab = s.indexOf('\t');
    if (tab !== -1) s = s.slice(0, tab);
  }
  if (s === '/dev/null') return null;
  if (s.startsWith('a/') || s.startsWith('b/')) s = s.slice(2);
  return s || null;
}

/** The two paths of a rename or copy with no `---`/`+++` lines (a 100%
 *  rename, a binary file), from its `rename from`/`rename to` lines, which
 *  hold one whole path each. */
function renamePathsFromBody(lines: string[]): { oldPath: string; newPath: string } | null {
  const from = lines.find(l => /^(rename|copy) from /.test(l));
  const to = lines.find(l => /^(rename|copy) to /.test(l));
  if (!from || !to) return null;
  return {
    oldPath: unescapeGitPath(from.replace(/^(rename|copy) from /, '')),
    newPath: unescapeGitPath(to.replace(/^(rename|copy) to /, '')),
  };
}

/** The path of an unquoted `a/P b/P` header whose two sides are the same
 *  path (a mode change, a binary edit), split at its middle: splitting at
 *  " b/" would cut a path that itself holds " b/". */
function symmetricHeaderPath(header: string): string | null {
  if (!header.startsWith('a/') || header.startsWith('"')) return null;
  const len = (header.length - 5) / 2;
  if (!Number.isInteger(len) || len <= 0) return null;
  const left = header.slice(2, 2 + len);
  return header.slice(2 + len, 5 + len) === ' b/' && header.slice(5 + len) === left ? left : null;
}

/** A path as git prints it, C-quoted (`"a\\tb"`) when it holds special bytes, decoded. */
export function unescapeGitPath(p: string): string {
  // Remove surrounding quotes if present
  if (p.startsWith('"') && p.endsWith('"')) {
    p = p.slice(1, -1);
  }
  // git emits non-ASCII bytes as runs of octal escapes (\NNN\NNN\NNN per
  // UTF-8 sequence). Collect consecutive runs into a byte buffer so we can
  // decode the multi-byte sequence as UTF-8 in one shot — `\355\225\234` is
  // "한" (U+D55C), not three U+00xx chars.
  let result = '';
  let i = 0;
  while (i < p.length) {
    if (p[i] === '\\' && i + 3 < p.length && /[0-3]/.test(p[i + 1]) && /[0-7]/.test(p[i + 2]) && /[0-7]/.test(p[i + 3])) {
      const bytes: number[] = [];
      while (i < p.length && p[i] === '\\' && i + 3 < p.length && /[0-3]/.test(p[i + 1]) && /[0-7]/.test(p[i + 2]) && /[0-7]/.test(p[i + 3])) {
        bytes.push(parseInt(p.slice(i + 1, i + 4), 8));
        i += 4;
      }
      result += Buffer.from(bytes).toString('utf-8');
      continue;
    }
    if (p[i] === '\\' && i + 1 < p.length) {
      const esc = p[i + 1];
      switch (esc) {
        // The escapes git's quote_c_style writes; any other byte is octal.
        case 'a': result += '\x07'; break;
        case 'b': result += '\b'; break;
        case 'v': result += '\v'; break;
        case 'f': result += '\f'; break;
        case 'n': result += '\n'; break;
        case 'r': result += '\r'; break;
        case 't': result += '\t'; break;
        case '\\': result += '\\'; break;
        case '"': result += '"'; break;
        default: result += esc;
      }
      i += 2;
      continue;
    }
    result += p[i];
    i++;
  }
  return result;
}
