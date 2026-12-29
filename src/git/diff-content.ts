import { mapLimit } from '../utils/map-limit';
import { CAT_FILE_FOUND_RE, parseBatchCheck } from './cat-file';
import type { DiffGitHost } from './git-diff';
import { GitError } from './git-error';
import { decodeContent } from './text-decoding';
import type { DiffData } from './types';

/** Largest file side whose full text rides along with a diff (for whole-file
 *  syntax highlighting). The webview stops highlighting whole files at a few
 *  thousand lines anyway, so bigger files are sent as hunks only instead of
 *  shipping megabytes over IPC. */
export const MAX_DIFF_CONTENT_BYTES = 2 * 1024 * 1024;

/** Room per blob in `cat-file --batch` output beyond its spec and content:
 *  the type, size and separators of its header line, and the trailing newline. */
const BLOB_HEADER_SLACK = 64;

/** Max working-tree reads (or `git show` fallbacks) for one diff at a time. */
const DIFF_CONTENT_CONCURRENCY = 8;

/** Where one side of a diff is read from. */
export type FileContentSource =
  | { kind: 'empty' }
  | { kind: 'ref'; ref: string }
  | { kind: 'index' }
  | { kind: 'working' };

/** Reads both sides' full text of a diff, for highlighting whole files. */
export class DiffContent {
  constructor(private readonly git: DiffGitHost) {}

  /** The object name `git cat-file`/`git show` reads one side from; null for a side not in git. */
  private blobSpec(source: FileContentSource, file: string): string | null {
    if (source.kind === 'ref') return `${source.ref}:${file}`;
    if (source.kind === 'index') return `:${file}`;
    return null;
  }

  /**
   * Text of many blobs from one `git cat-file --batch`, instead of a `git show`
   * per file and side. A missing object (the absent side of an added or deleted
   * file) reads as '', a blob over {@link MAX_DIFF_CONTENT_BYTES} as null. A
   * spec with a line break can't go through the line protocol and is left out:
   * {@link readFileContent} reads it on its own.
   */
  private async readBlobs(specs: string[]): Promise<Map<string, string | null>> {
    const batch = [...new Set(specs)].filter(spec => !/[\r\n]/.test(spec));
    const blobs = new Map<string, string | null>();
    if (batch.length === 0) return blobs;
    // latin1: one char per byte, so blob sizes index the output directly.
    // --batch prints every blob in full, oversized ones too: cap the output
    // at what blobs within the limit can fill, so one huge file stops git
    // early instead of streaming up to the default buffer only to be dropped.
    const read = (list: string[]) => this.git.exec(['cat-file', '--batch'], {
      stdin: list.join('\n') + '\n',
      decode: 'binary',
      maxBufferBytes: list.reduce((n, spec) => n + MAX_DIFF_CONTENT_BYTES + spec.length + BLOB_HEADER_SLACK, 0),
    });
    let list = batch;
    let raw: string;
    try {
      raw = await read(list);
    } catch {
      // A blob far over the cap stopped the read. Size them all with one more
      // call, set the oversized and the missing aside, and read the rest, so
      // one big file doesn't send every other side to a `git show` of its own.
      try {
        list = await this.blobsWithinCap(batch, blobs);
        if (list.length === 0) return blobs;
        raw = await read(list);
      } catch {
        return blobs; // each side then falls back to its own (size-capped) read
      }
    }
    let pos = 0;
    for (const spec of list) {
      const eol = raw.indexOf('\n', pos);
      if (eol < 0) break;
      // A found object is `<oid> <type> <size>`. Anything else (`<spec> missing`,
      // `<spec> ambiguous`) has no body, and its spec may hold spaces, so it is
      // told apart by shape rather than by counting fields.
      const header = CAT_FILE_FOUND_RE.exec(raw.slice(pos, eol));
      pos = eol + 1;
      if (!header) { blobs.set(spec, ''); continue; }
      const size = Number(header[2]);
      const body = raw.slice(pos, pos + size);
      pos += size + 1;
      if (header[1] !== 'blob') blobs.set(spec, '');
      else if (size > MAX_DIFF_CONTENT_BYTES) blobs.set(spec, null);
      else blobs.set(spec, decodeContent(Buffer.from(body, 'latin1'), this.git.fallbackEncoding()));
    }
    return blobs;
  }

  /** The specs in `batch` whose blob fits {@link MAX_DIFF_CONTENT_BYTES}, by
   *  `cat-file --batch-check`; the others get their result in `blobs` (null
   *  for an oversized blob, '' for a missing object or a non-blob). */
  private async blobsWithinCap(batch: string[], blobs: Map<string, string | null>): Promise<string[]> {
    const raw = await this.git.exec(['cat-file', '--batch-check'], { stdin: batch.join('\n') + '\n' });
    const found = parseBatchCheck(raw, batch.length);
    const small: string[] = [];
    batch.forEach((spec, i) => {
      const object = found[i];
      if (!object || object.type !== 'blob') blobs.set(spec, '');
      else if (object.size > MAX_DIFF_CONTENT_BYTES) blobs.set(spec, null);
      else small.push(spec);
    });
    return small;
  }

  /** File text for one side of a diff; null when it is larger than
   *  {@link MAX_DIFF_CONTENT_BYTES} (the diff is then sent without content). */
  private async readFileContent(source: FileContentSource, file: string, blobs: Map<string, string | null>): Promise<string | null> {
    try {
      if (source.kind === 'empty') return '';
      if (source.kind === 'working') {
        const { repoHost } = this.git;
        const full = repoHost.path.join(this.git.repoPath, file);
        const info = await repoHost.lstat(full);
        // Gone since git listed it: that side is empty.
        if (!info) return '';
        // git diffs a symlink as the path it holds, not the file it leads to.
        if (info.isSymbolicLink) return await repoHost.readLink(full);
        if (info.size > MAX_DIFF_CONTENT_BYTES) return null;
        return decodeContent(await repoHost.readFile(full), this.git.fallbackEncoding());
      }
      const spec = this.blobSpec(source, file)!;
      const batched = blobs.get(spec);
      if (batched !== undefined) return batched;
      return await this.git.exec(['show', spec], { decode: 'content', maxBufferBytes: MAX_DIFF_CONTENT_BYTES });
    } catch (err) {
      if (err instanceof GitError && err.exitCode === null && / exceeded \d+ bytes$/.test(err.stderr)) return null;
      // Added/deleted/renamed files may be absent on one side. Treat that side as
      // empty so full-file tokenization can still map the present side accurately.
      return '';
    }
  }

  /** The diffs with both sides' full text, where it is small enough. */
  async attach(
    diffs: DiffData[],
    oldSource: FileContentSource,
    newSource: FileContentSource,
  ): Promise<DiffData[]> {
    for (const source of [oldSource, newSource]) {
      if (source.kind === 'ref') this.git.assertSafeRef(source.ref, 'read file content');
    }
    const sides = diffs.filter(diff => !diff.isBinary).map(diff => {
      const oldPath = diff.oldFile ?? diff.file;
      const newPath = diff.newFile ?? diff.file;
      this.git.assertSafePath(oldPath, 'read file content');
      this.git.assertSafePath(newPath, 'read file content');
      return { diff, oldPath, newPath };
    });
    const blobs = await this.readBlobs(sides.flatMap(({ oldPath, newPath }) =>
      [this.blobSpec(oldSource, oldPath), this.blobSpec(newSource, newPath)].filter((spec): spec is string => spec !== null)));
    const withContent = new Map(await mapLimit(sides, DIFF_CONTENT_CONCURRENCY, async ({ diff, oldPath, newPath }) => {
      const [oldText, newText] = await Promise.all([
        this.readFileContent(oldSource, oldPath, blobs),
        this.readFileContent(newSource, newPath, blobs),
      ]);
      const result: DiffData = oldText === null || newText === null
        ? diff
        : { ...diff, content: { oldText, newText, oldPath, newPath } };
      return [diff, result] as const;
    }));
    return diffs.map(diff => withContent.get(diff) ?? diff);
  }
}
