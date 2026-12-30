import type { GitService } from '../git/git-service';
import type { BranchData, RemoteInfo, RemoteTags } from '../git/types';
import { runInBackground } from '../utils/background';
import { logWarning } from '../utils/log';
import type { ExtensionMessage } from '../utils/message-bus';

export interface RemoteTagsHost {
  readonly gitService: Pick<GitService, 'tagsOnRemotes'>;
  post(msg: ExtensionMessage): void;
}

/** What belongs to one repository; replaced as a whole on a switch. */
interface RepoState {
  /** What each local tag is on, by name, as last read; null before that. */
  tags: ReadonlyMap<string, string> | null;
  /** The remotes as last read. */
  remotes: readonly RemoteInfo[];
  /** The local tags the last look compared, or is comparing. */
  seen: ReadonlySet<string>;
  /** The tags each remote had when it last answered. */
  found: RemoteTags[];
  /** Something may have changed on a remote since the last look. */
  outdated: boolean;
}

const addresses = (remotes: readonly RemoteInfo[]) => JSON.stringify(remotes.map(r => [r.name, r.fetchUrl]));

const newState = (): RepoState => ({ tags: null, remotes: [], seen: new Set(), found: [], outdated: true });

/**
 * Finds out which tags are on a remote, for the cloud on their badges. git
 * keeps no record of that, so the remotes are asked: when the graph opens,
 * after an operation that can change it, and for a tag not seen before. A tag
 * pushed in a terminal shows with the next look.
 */
export class PanelRemoteTags {
  private state = newState();
  private looking = false;
  /** Asked for while a look was going on, which may have read too early. */
  private lookAgain = false;

  constructor(private readonly host: RemoteTagsHost) {}

  /** The refs as just read. */
  onRefs({ tags, remotes }: Pick<BranchData, 'tags' | 'remotes'>): void {
    const { state } = this;
    const before = state.tags;
    state.tags = new Map(tags.map(tag => [tag.name, tag.hash]));
    const remotesChanged = addresses(remotes) !== addresses(state.remotes);
    state.remotes = remotes;

    // A tag that went to another commit is no longer what a remote has. One that
    // was deleted can come back on another, and is then as good as new.
    const moved = new Set(tags.filter(tag => before?.has(tag.name) && before.get(tag.name) !== tag.hash).map(tag => tag.name));
    const deleted = new Set([...before?.keys() ?? []].filter(name => !state.tags?.has(name)));
    const outdated = (name: string) => moved.has(name) || deleted.has(name);
    if (deleted.size > 0) {
      state.seen = new Set([...state.seen].filter(name => !deleted.has(name)));
      // The answer on its way may still have them.
      if (this.looking) this.lookAgain = true;
    }
    const remoteNames = new Set(remotes.map(r => r.name));
    const gone = state.found.some(({ remote, tags: names }) => !remoteNames.has(remote) || names.some(outdated));
    if (gone) {
      state.found = state.found.filter(({ remote }) => remoteNames.has(remote))
        .map(({ remote, tags: names }) => ({ remote, tags: names.filter(name => !outdated(name)) }));
      this.post();
    }

    if (state.outdated || remotesChanged || moved.size > 0 || tags.some(tag => !state.seen.has(tag.name))) this.look();
  }

  /** The webview starts afresh: tell it what is known. */
  onWebviewReady(): void {
    if (this.state.found.length > 0) this.post();
  }

  /** The remotes' tags may have changed: look with the refresh that follows. */
  expectChange(): void {
    this.state.outdated = true;
  }

  /** Something was pushed, and no refresh has to follow. */
  onPushed(): void {
    this.look();
  }

  reset(): void {
    this.state = newState();
    this.post();
  }

  private post(): void {
    this.host.post({ type: 'remoteTags', payload: { remotes: this.state.found } });
  }

  private look(): void {
    const { tags, remotes } = this.state;
    if (!tags?.size || remotes.length === 0) return;
    if (this.looking) {
      this.lookAgain = true;
      return;
    }
    runInBackground(this.read(), "reading the remotes' tags");
  }

  private async read(): Promise<void> {
    this.looking = true;
    try {
      do {
        this.lookAgain = false;
        const { state } = this;
        state.outdated = false;
        // Known before the answer, so that a remote that can't be read isn't
        // asked again on every refresh.
        state.seen = new Set(state.tags?.keys());
        const answer = await this.host.gitService.tagsOnRemotes(state.remotes.map(r => r.name)).catch((err: unknown) => {
          logWarning('comparing the tags with the remotes failed', err);
          return null;
        });
        if (!answer || state !== this.state) continue;
        state.seen = new Set([...state.seen, ...answer.compared]);
        // One that didn't answer keeps what it had.
        state.found = answer.remotes.flatMap(({ remote, tags }) => {
          const names = tags ?? state.found.find(known => known.remote === remote)?.tags;
          return names ? [{ remote, tags: names }] : [];
        });
        this.post();
      } while (this.lookAgain);
    } finally {
      this.looking = false;
    }
  }
}
