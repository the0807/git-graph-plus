import { fileStatus, type FileStatus } from './file-status';
import { isImagePath } from './image-types';
import type { ChangedFile, DiffData, DiffHunk, FileLines } from './types';

/**
 * Parse `git diff --name-status -z`: renames and copies expose the new path
 * and `oldPath`. NUL-separated, because without -z git C-quotes a path with
 * `"`, `\\`, a tab or a newline in it (core.quotePath only covers non-ASCII),
 * and the quoted name no longer names the file.
 */
export function parseNameStatus(raw: string): ChangedFile[] {
  const tokens = raw.split('\0');
  const out: ChangedFile[] = [];
  for (let i = 0; i < tokens.length;) {
    const field = tokens[i].trim();
    if (!field) { i++; continue; }
    const status = fileStatus(field.charAt(0));
    // Renames/copies: `R<score>\0<old>\0<new>`.
    if (status === 'R' || status === 'C') {
      out.push({ path: tokens[i + 2] ?? '', status, oldPath: tokens[i + 1] ?? '' });
      i += 3;
    } else {
      out.push({ path: tokens[i + 1] ?? '', status });
      i += 2;
    }
  }
  return out.filter(f => f.path !== '');
}

/** Parse `git diff --numstat -z`; a renamed file by its new path, and a binary
 *  one, which has no lines, left out. */
export function parseNumstat(raw: string): FileLines[] {
  const tokens = raw.split('\0');
  const out: FileLines[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const [, added, deleted, name] = /^\s*(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(tokens[i]) ?? [];
    if (name === undefined) continue;
    // Renames/copies: `<added>\t<deleted>\t\0<old>\0<new>`.
    if (name === '') i += 2;
    const path = name || tokens[i];
    if (path && added !== '-') out.push({ path, added: Number(added), deleted: Number(deleted) });
  }
  return out;
}

/** The union of several file lists; of a file in more than one, the entry that
 *  says most (a rename over a change). */
export function mergeNameStatus(lists: Array<ChangedFile[]>): ChangedFile[] {
  const priority: Record<FileStatus, number> = { R: 5, C: 4, A: 3, D: 2, M: 1, T: 0, U: 0, N: 0 };
  const merged = new Map<string, ChangedFile>();
  for (const entries of lists) {
    for (const e of entries) {
      const existing = merged.get(e.path);
      if (!existing || priority[e.status] > priority[existing.status]) {
        merged.set(e.path, e);
      }
    }
  }
  return Array.from(merged.values());
}

/** Parse a unified diff, one entry per file. */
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
