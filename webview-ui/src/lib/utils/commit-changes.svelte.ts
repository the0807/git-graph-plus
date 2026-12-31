import { untrack } from 'svelte';
import { fileKey, isWorktreeRow, STAGED_PREFIX } from '../../../../src/git/uncommitted';
import type { ChangedFile, FileLines, Commit, CommitSignature, DiffData, LfsFile, LfsLock, MultiCommitFileCommit } from '../types';
import { commitStore } from '../stores/commits.svelte';
import { uiStore } from '../stores/ui.svelte';
import { getVsCodeApi, type SentMessage } from '../vscode-api';
import { shortHash } from './hash-abbrev.svelte';

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Commits that follow each other faster are gone through with a key held down. */
const REST_MS = 100;

const commitKey = (commits: MultiCommitFileCommit[]): string => commits.map(c => `${c.commit}:${c.oldPath ?? ''}`).join(',');

/** What the details panel shows as changed: a commit's files, a comparison's or
 *  those of a selection of commits, with the diffs opened so far. */
export class CommitChanges {
  /** The commit whose changes these are; '' for a comparison. */
  hash = $state('');
  // Raw: replaced whole, never edited in place, and a large commit's diffs
  // (every line of every hunk) are too big to proxy deeply.
  files = $state.raw<ChangedFile[]>([]);
  /** Whether `files` has come; until then, none doesn't mean nothing changed. */
  loaded = $state(false);
  /** By fileKey, as all here that names a file: the path, but for the changes of a worktree. */
  private diffs = $state.raw<ReadonlyMap<string, DiffData>>(new Map());
  // A 3+ commit selection: which selected commits changed each file (null
  // outside that mode), and the per-commit diffs of the files opened so far.
  private multiFileCommits = $state.raw<Map<string, MultiCommitFileCommit[]> | null>(null);
  private sectionCache = $state.raw(new Map<string, Array<{ commit: string; diff: DiffData }>>());
  /** The files asked for that got no diff, and whether that was a failure. */
  private withoutDiff = $state.raw<ReadonlyMap<string, { failed: boolean }>>(new Map());
  /** The files in another worktree go on changing, and the host sends them
   *  again and again: which time this is, and the one each diff was asked at. */
  private round = $state(0);
  private askedAt = new Map<string, number>();
  /** What is new there: the files, and the open file's diff (null if it has no
   *  change any more). Both wait for showUpdate(), so that what is being read
   *  isn't pulled away and the list fits the diff beside it. */
  private newFiles = $state.raw<ChangedFile[] | null>(null);
  private newDiff = $state.raw<{ file: string; diff: DiffData | null } | null>(null);
  /** The lines gained and lost, by fileKey; null until they are counted. */
  private lines = $state.raw<ReadonlyMap<string, FileLines> | null>(null);
  /** Those of `newFiles`, which wait with them. */
  private newLines: ReadonlyMap<string, FileLines> | null = null;
  private lfsFiles = $state.raw<LfsFile[]>([]);
  private lfsLocks = $state.raw<LfsLock[]>([]);
  /** On-demand signature for the selected commit, fetched independently of the
   *  graph-wide setting so the panel always shows verification status. */
  signature = $state.raw<CommitSignature | null>(null);

  /** Of all files listed; null until they are counted. */
  readonly totalLines = $derived.by(() => {
    if (!this.lines) return null;
    let added = 0;
    let deleted = 0;
    for (const file of this.files) {
      const lines = this.lines.get(fileKey(file));
      added += lines?.added ?? 0;
      deleted += lines?.deleted ?? 0;
    }
    return { added, deleted };
  });

  readonly lfsFileSet = $derived(new Set(this.lfsFiles.map(f => f.path)));
  readonly lfsLockMap = $derived(new Map(this.lfsLocks.map(l => [l.path, l.owner])));

  private loadedAt = -Infinity;
  private asking: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly commit: () => Commit | undefined) {}

  dispose(): void {
    clearTimeout(this.asking);
  }

  clear(): void {
    this.files = [];
    this.lines = null;
    this.newLines = null;
    this.loaded = false;
    this.withoutDiff = new Map();
    this.diffs = new Map();
    this.askedAt.clear();
    this.newFiles = null;
    this.newDiff = null;
    this.resetMultiCommit();
  }

  private resetMultiCommit(): void {
    this.multiFileCommits = null;
    this.sectionCache = new Map();
  }

  /** Show the changes of another commit, or with '' of what is compared. */
  load(hash: string): void {
    this.hash = hash;
    this.clear();
    this.signature = null;
    clearTimeout(this.asking);
    if (!hash) return;
    // The first one is asked for at once, then only the one that stays: each
    // costs the host some git runs.
    const passing = performance.now() - this.loadedAt < REST_MS;
    this.loadedAt = performance.now();
    if (passing) this.asking = setTimeout(() => this.ask(hash), REST_MS);
    else this.ask(hash);
  }

  private ask(hash: string): void {
    const vscode = getVsCodeApi();
    vscode.postMessage({ type: 'getCommitDiff', payload: { hash } });
    // No commit, so there is nothing more to ask.
    if (isWorktreeRow(hash)) return;
    vscode.postMessage({ type: 'getLfsFiles' });
    vscode.postMessage({ type: 'getCommitSignature', payload: { hash } });
  }

  /** A renamed file's path before the change. git pairs the two sides as a
   *  rename only when it is given both paths; with the new one alone the file
   *  reads as wholly added. */
  oldPathOf(file: string): string | undefined {
    return this.find(file)?.oldPath;
  }

  private find(key: string): ChangedFile | undefined {
    return this.files.find(f => fileKey(f) === key);
  }

  has(key: string): boolean {
    return this.find(key) !== undefined;
  }

  /** The file of a key; also one that isn't listed any more. */
  fileOf(key: string): { path: string; oldPath?: string; staged?: boolean } {
    const staged = key.startsWith(STAGED_PREFIX) && isWorktreeRow(this.hash);
    return this.find(key) ?? (staged ? { path: key.slice(STAGED_PREFIX.length), staged } : { path: key });
  }

  linesOf(key: string): FileLines | undefined {
    return this.lines?.get(key);
  }

  diffOf(file: string | null): DiffData | null {
    return (file !== null && this.diffs.get(file)) || null;
  }

  /** Whether the worktree has other changes by now than those shown. */
  get outdated(): boolean {
    return this.newFiles !== null || this.newDiff !== null;
  }

  /** Show the worktree as it is now. */
  showUpdate(): void {
    const { newFiles, newDiff } = this;
    this.newFiles = null;
    this.newDiff = null;
    if (newFiles) this.files = newFiles;
    if (this.newLines) this.lines = this.newLines;
    this.newLines = null;
    const listed = new Set(this.files.map(fileKey));
    const diffs = new Map([...this.diffs].filter(([key]) => listed.has(key) && key !== newDiff?.file));
    if (newDiff?.diff) diffs.set(newDiff.file, newDiff.diff);
    this.diffs = diffs;
    if (newDiff && !newDiff.diff) this.setWithoutDiff(newDiff.file, { failed: false });
  }

  /** Another file of a worktree was opened: the ones before it are read anew
   *  when they are opened again. */
  private forgetOthers(file: string): void {
    const others = [...this.askedAt.keys()].filter(asked => asked !== file);
    if (others.length === 0) return;
    for (const other of others) this.askedAt.delete(other);
    this.diffs = new Map([...this.diffs].filter(([key]) => key === file));
    if (this.newDiff?.file !== file) this.newDiff = null;
  }

  /** What to show in place of a file's diff that isn't there. */
  waitingFor(file: string): 'loading' | 'failed' | null {
    if (this.diffOf(file) || this.sectionCache.get(file)?.length) return null;
    const answer = this.withoutDiff.get(file);
    if (!answer) return 'loading';
    return answer.failed ? 'failed' : null;
  }

  // Untracked: it is also called from the effects that ask for a diff.
  private setWithoutDiff(file: string, answer: { failed: boolean } | null): void {
    const next = new Map(untrack(() => this.withoutDiff));
    if (answer) next.set(file, answer);
    else if (!next.delete(file)) return;
    this.withoutDiff = next;
  }

  /** A file's diff in each selected commit that changed it. */
  sectionsOf(file: string | null) {
    return ((file && this.sectionCache.get(file)) || [])
      .map(s => ({ ...s, shortHash: shortHash(s.commit), subject: commitStore.getCommit(s.commit)?.subject ?? '' }));
  }

  /** Ask for a file's diff in the commit, unless it is here already. */
  requestDiff(file: string): void {
    const { round } = this;
    if (isWorktreeRow(this.hash)) {
      untrack(() => this.forgetOthers(file));
      // Once a look, whatever the answer was: the next one asks again.
      if (this.askedAt.get(file) === round) return;
    }
    const again = this.askedAt.has(file);
    if (!this.hash || (this.diffOf(file) && this.askedAt.get(file) === round)) return;
    this.askedAt.set(file, round);
    // One that is read again stays until the new one is here.
    if (!again) this.setWithoutDiff(file, null);
    const { path, oldPath, staged } = untrack(() => this.fileOf(file));
    getVsCodeApi().postMessage({ type: 'getFileDiff', payload: { hash: this.hash, file: path, oldPath, staged } });
  }

  /** Compare mode (two commits, or a commit vs the working tree) gets only the
   *  file list up front; fetch the opened file's diff on demand. The 3+ commit
   *  selection has its own per-file request below. */
  requestCompareDiff(file: string): void {
    const ref1 = uiStore.compareRef1;
    if (this.commit() || !uiStore.comparing || !ref1 || this.multiFileCommits || this.diffOf(file)) return;
    this.setWithoutDiff(file, null);
    getVsCodeApi().postMessage({ type: 'getCompareFileDiff', payload: { ref1, ref2: uiStore.compareRef2, file, oldPath: this.oldPathOf(file) } });
  }

  /** A 3+ commit selection reads an opened file's per-commit diffs on demand. */
  requestSections(file: string): void {
    if (!this.multiFileCommits || this.commit() || !uiStore.comparing || this.sectionCache.has(file)) return;
    this.setWithoutDiff(file, null);
    const commits = this.multiFileCommits.get(file);
    if (commits) getVsCodeApi().postMessage({ type: 'getMultiCommitFileSections', payload: { file, commits } });
  }

  receive(msg: SentMessage): void {
    switch (msg.type) {
      case 'multiCommitFilesData':
        if (this.commit() || !uiStore.comparing) return; // only valid in compare mode
        this.files = msg.payload.files.map(({ commits: _commits, ...f }) => f);
        this.lines = null;
        this.loaded = true;
        this.diffs = new Map();
        this.multiFileCommits = new Map(msg.payload.files.map(f => [f.path, f.commits]));
        this.sectionCache = new Map();
        break;
      case 'multiCommitFileSectionsData': {
        // Sections for a selection the user has since changed are dropped.
        const current = this.multiFileCommits?.get(msg.payload.file);
        if (!current || commitKey(current) !== commitKey(msg.payload.commits)) return;
        if (msg.payload.sections.length === 0) this.setWithoutDiff(msg.payload.file, { failed: !!msg.payload.failed });
        // A failed one is asked for again when the file is next opened.
        if (!msg.payload.failed) this.sectionCache = new Map(this.sectionCache).set(msg.payload.file, msg.payload.sections);
        break;
      }
      case 'commitDiffData':
        // Discard stale responses from previous commit selections
        if (msg.payload.hash !== this.hash) return;
        // Of a commit it comes once.
        if (this.loaded && isWorktreeRow(this.hash)) {
          this.round++;
          this.newFiles = same(this.files, msg.payload.files) ? null : msg.payload.files;
          if (!this.newFiles) this.newLines = null;
          return;
        }
        this.files = msg.payload.files;
        this.lines = null;
        this.loaded = true;
        this.resetMultiCommit();
        break;
      case 'fileLinesData': {
        if (msg.payload.hash !== this.hash || !this.loaded) return;
        const lines = new Map(msg.payload.lines.map(f => [fileKey(f), f]));
        if (this.newFiles) this.newLines = lines;
        else this.lines = lines;
        break;
      }
      case 'fileDiffData': {
        const { hash, diff, failed, compare } = msg.payload;
        const file = fileKey({ path: msg.payload.file, staged: msg.payload.staged });
        if (hash !== this.hash) return;
        // A compare diff for a comparison the user has since left.
        if (compare && (this.commit() || !uiStore.comparing || compare.ref1 !== uiStore.compareRef1 || compare.ref2 !== uiStore.compareRef2)) return;
        if (isWorktreeRow(hash)) {
          // Of a file that was left meanwhile.
          if (!this.askedAt.has(file)) return;
          const shown = this.diffOf(file);
          if (shown) {
            if (!failed) this.newDiff = same(shown, diff) ? null : { file, diff };
            return;
          }
        }
        if (diff) this.diffs = new Map(this.diffs).set(file, diff);
        else this.setWithoutDiff(file, { failed: !!failed });
        break;
      }
      case 'lfsData':
        this.lfsFiles = msg.payload.files;
        this.lfsLocks = msg.payload.locks;
        break;
      case 'commitSignatureData':
        // Discard stale responses from previous commit selections.
        if (msg.payload.hash === this.hash) this.signature = msg.payload.signature;
        break;
    }
  }
}
