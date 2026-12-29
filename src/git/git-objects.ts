import { literalPaths } from './pathspec';

/** Largest image the diff view loads, from git or the working tree. */
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const IMAGE_TIMEOUT_MS = 30_000;

// The empty tree object, keyed by the repo's hash algorithm. Used as the diff
// base for root commits (no parent) so the diff renders the file as fully added.
const EMPTY_TREE: Record<string, string> = {
  sha1: '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  sha256: '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321',
};

/** The git access GitObjects needs, provided by GitService. */
export interface ObjectsGitHost {
  exec(args: string[], options?: { stdin?: string; decode?: 'base64'; maxBufferBytes?: number; timeout?: number }): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  assertSafePath(path: string, context: string): void;
}

/**
 * Reading objects at a ref for the diff views: a commit's diff base, the
 * empty tree, whether a file exists at a ref, and an image's bytes.
 */
export class GitObjects {
  constructor(private readonly git: ObjectsGitHost) {}

  /**
   * Resolves the base revision a single-commit diff compares against — the
   * commit's first parent — to a full SHA. Markdown-diff tooling (mddiff and
   * similar) can't parse the `<sha>~1` shorthand and so can't tell which
   * revisions a diff compares (#51); it needs a plain object name. Root commits
   * have no parent, so we return the empty tree object instead.
   */
  async resolveDiffBaseRef(commitHash: string): Promise<string> {
    this.git.assertSafeRef(commitHash, 'resolveDiffBaseRef');
    try {
      const parent = (await this.git.exec(['rev-parse', '--verify', '--quiet', `${commitHash}~1`])).trim();
      if (parent) return parent;
    } catch {
      // `--quiet` exits non-zero with no output when the parent doesn't exist
      // (root commit) — fall through to the empty tree.
    }
    return this.getEmptyTreeRef();
  }

  private emptyTreeRef: Promise<string> | null = null;

  /**
   * The empty tree object name for this repo's hash algorithm. Diffing against
   * it renders a file as fully added — the only ref the built-in git content
   * provider treats as "missing file ⇒ empty content" instead of throwing
   * `FileNotFound`. Used as the base side when opening a new file's changes in
   * the editor (a brand-new file has no HEAD/index version to diff against).
   * Read once per repo; a failed read is retried next time.
   */
  getEmptyTreeRef(): Promise<string> {
    this.emptyTreeRef ??= this.git.exec(['rev-parse', '--show-object-format'])
      .then(out => EMPTY_TREE[out.trim()] ?? EMPTY_TREE.sha1)
      .catch((err: unknown) => { this.emptyTreeRef = null; throw err; });
    return this.emptyTreeRef;
  }

  /**
   * A tree with just `file` as it is in the index, or the empty tree when it
   * isn't there. It names what another worktree has staged in a way the open
   * repository can read too, as they share their objects. Unlike `write-tree`
   * it doesn't lock the index, which someone may be committing from.
   */
  async indexTreeOf(file: string): Promise<string> {
    this.git.assertSafePath(file, 'indexTreeOf');
    const raw = await this.git.exec(['ls-files', '--stage', '-z', '--', ...literalPaths([file])]);
    const entry = raw.split('\0').map(line => /^(\d+) ([0-9a-f]+) 0\t([^]*)$/.exec(line)).find(match => match?.[3] === file);
    if (!entry) return this.getEmptyTreeRef();
    let [, mode, object] = entry;
    for (const name of file.split('/').reverse()) {
      const type = mode === '040000' ? 'tree' : mode === '160000' ? 'commit' : 'blob';
      object = (await this.git.exec(['mktree', '-z'], { stdin: `${mode} ${type} ${object}\t${name}\0` })).trim();
      mode = '040000';
    }
    return object;
  }

  /**
   * Whether `file` exists at `ref` (`ref === ''` checks the index, `:<path>`).
   * Used to pick a diff side's base: a file that's absent at a ref — added or
   * deleted across the diff — must fall back to the empty tree, the only ref
   * the built-in git content provider renders as empty content instead of
   * throwing `FileNotFound` (which surfaces as "cannot open editor, file not
   * found").
   */
  async fileExistsAtRef(ref: string, file: string): Promise<boolean> {
    if (ref !== '') this.git.assertSafeRef(ref, 'fileExistsAtRef');
    this.git.assertSafePath(file, 'fileExistsAtRef');
    try {
      await this.git.exec(['cat-file', '-e', `${ref}:${file}`]);
      return true;
    } catch {
      return false;
    }
  }

  /** An image at `ref`, or in the index for ''. */
  async getImageBase64(ref: string, filePath: string): Promise<string> {
    if (ref !== '') this.git.assertSafeRef(ref, 'show');
    this.git.assertSafePath(filePath, 'show');
    return this.git.exec(['show', `${ref}:${filePath}`], {
      decode: 'base64',
      maxBufferBytes: MAX_IMAGE_BYTES,
      timeout: IMAGE_TIMEOUT_MS,
    });
  }
}

/**
 * The older side of a comparison as a ref git can read. A multi-selection
 * compares from its oldest commit's parent, written `<commit>^`: resolved as a
 * commit diff's base, so a root commit's (which has none) is the empty tree.
 */
export async function resolveCompareBase(git: Pick<GitObjects, 'resolveDiffBaseRef'>, ref: string): Promise<string> {
  return ref.endsWith('^') ? git.resolveDiffBaseRef(ref.slice(0, -1)) : ref;
}
