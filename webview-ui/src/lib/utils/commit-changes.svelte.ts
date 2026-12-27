import { untrack } from 'svelte';
import type { ChangedFile, Commit, CommitSignature, DiffData, LfsFile, LfsLock, MultiCommitFileCommit } from '../types';
import { commitStore } from '../stores/commits.svelte';
import { uiStore } from '../stores/ui.svelte';
import { getVsCodeApi, type ExtensionMessage } from '../vscode-api';
import { shortHash } from './hash-abbrev.svelte';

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
  private diffs = $state.raw<DiffData[]>([]);
  // A 3+ commit selection: which selected commits changed each file (null
  // outside that mode), and the per-commit diffs of the files opened so far.
  private multiFileCommits = $state.raw<Map<string, MultiCommitFileCommit[]> | null>(null);
  private sectionCache = $state.raw(new Map<string, Array<{ commit: string; diff: DiffData }>>());
  /** The files asked for that got no diff, and whether that was a failure. */
  private withoutDiff = $state.raw<ReadonlyMap<string, { failed: boolean }>>(new Map());
  private lfsFiles = $state.raw<LfsFile[]>([]);
  private lfsLocks = $state.raw<LfsLock[]>([]);
  /** On-demand signature for the selected commit, fetched independently of the
   *  graph-wide setting so the panel always shows verification status. */
  signature = $state.raw<CommitSignature | null>(null);

  readonly lfsFileSet = $derived(new Set(this.lfsFiles.map(f => f.path)));
  readonly lfsLockMap = $derived(new Map(this.lfsLocks.map(l => [l.path, l.owner])));

  constructor(private readonly commit: () => Commit | undefined) {}

  clear(): void {
    this.files = [];
    this.loaded = false;
    this.withoutDiff = new Map();
    this.diffs = [];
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
    if (!hash) return;
    const vscode = getVsCodeApi();
    vscode.postMessage({ type: 'getCommitDiff', payload: { hash } });
    vscode.postMessage({ type: 'getLfsFiles' });
    vscode.postMessage({ type: 'getCommitSignature', payload: { hash } });
  }

  /** A renamed file's path before the change. git pairs the two sides as a
   *  rename only when it is given both paths; with the new one alone the file
   *  reads as wholly added. */
  oldPathOf(file: string): string | undefined {
    return this.files.find(f => f.path === file)?.oldPath;
  }

  diffOf(file: string | null): DiffData | null {
    return this.diffs.find(d => d.file === file) ?? null;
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
    if (!this.hash || this.diffOf(file)) return;
    this.setWithoutDiff(file, null);
    getVsCodeApi().postMessage({ type: 'getFileDiff', payload: { hash: this.hash, file, oldPath: this.oldPathOf(file) } });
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

  receive(msg: ExtensionMessage): void {
    switch (msg.type) {
      case 'multiCommitFilesData':
        if (this.commit() || !uiStore.comparing) return; // only valid in compare mode
        this.files = msg.payload.files.map(({ commits: _commits, ...f }) => f);
        this.loaded = true;
        this.diffs = [];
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
        this.files = msg.payload.files;
        this.loaded = true;
        this.resetMultiCommit();
        break;
      case 'fileDiffData': {
        const { hash, file, diff, failed, compare } = msg.payload;
        if (hash !== this.hash) return;
        // A compare diff for a comparison the user has since left.
        if (compare && (this.commit() || !uiStore.comparing || compare.ref1 !== uiStore.compareRef1 || compare.ref2 !== uiStore.compareRef2)) return;
        if (diff) this.diffs = [...this.diffs.filter(d => d.file !== file), diff];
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
