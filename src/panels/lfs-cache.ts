import type { LfsData } from '../utils/message-bus';
import type { RepoChange } from '../git/types';

/** What the cache reads LFS data through: the panel's GitService. */
export interface LfsSource {
  lfsLsFiles(): Promise<LfsData['files']>;
  lfsLocks(): Promise<LfsData['locks']>;
}

/**
 * The panel's LFS answer (files at HEAD and the lock server's locks), kept
 * across commit clicks. It doesn't depend on the selected commit, and the
 * locks come from the network, so it is reused until something changes: a
 * watcher event, a repo switch, a lock/unlock or a manual refresh. Locks are
 * only asked for when the repo tracks LFS files, so repos without LFS never
 * touch the lock server (issue #70).
 */
export class LfsCache {
  private entry: { source: LfsSource; data: Promise<LfsData>; filesStale: boolean } | null = null;

  /** The answer for `source`, read again when `fresh` or out of date. */
  get(source: LfsSource, fresh = false): Promise<LfsData> {
    const cached = this.entry?.source === source ? this.entry : null;
    if (fresh || !cached || cached.filesStale) {
      // A working-tree or index edit can change the LFS file list (ls-files
      // also reads the index) but not the lock server's answer, so a save
      // re-reads the files and keeps the locks instead of asking the server.
      const data = readLfsData(source, !fresh && cached ? cached.data : null);
      const entry = { source, data, filesStale: false };
      this.entry = entry;
      // A failure isn't cached; the next click tries again.
      data.catch(() => { if (this.entry === entry) this.entry = null; });
    }
    return this.entry!.data;
  }

  /** A repo change: a working-tree edit makes the files stale, anything else
   *  drops the whole answer. */
  onRepoChanged(what: RepoChange): void {
    if (what === 'status' && this.entry) this.entry.filesStale = true;
    else this.entry = null;
  }
}

/** `previous`: an earlier answer whose locks are still current. */
async function readLfsData(source: LfsSource, previous: Promise<LfsData> | null): Promise<LfsData> {
  const files = await source.lfsLsFiles();
  if (files.length === 0) return { files, locks: [] };
  // Locks were only asked for when there were LFS files.
  const reusable = previous ? await previous.then(p => (p.files.length > 0 ? p : null), () => null) : null;
  return { files, locks: reusable ? reusable.locks : await source.lfsLocks() };
}
