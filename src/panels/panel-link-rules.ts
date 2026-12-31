import type { GitService } from '../git/git-service';
import type { BranchData } from '../git/types';
import { mainRemote } from '../git/upstream-ref';
import { resolveCommitLinkRules, webSourceUrl, type LinkRule } from '../git/commit-link-rules';
import { runInBackground } from '../utils/background';
import { readCommitLinkSettings } from '../utils/config';
import type { ExtensionMessage } from '../utils/message-bus';

type RemotesRead = Pick<BranchData, 'remotes' | 'preferredRemote'>;

export interface LinkRulesHost {
  readonly gitService: GitService;
  readonly repoPath: string;
  readonly repoToken: number;
  post(msg: ExtensionMessage): void;
}

/** The rules that turn issue numbers in commit messages into links. */
export class PanelLinkRules {
  /** mtime of the git config the posted link rules were read from. */
  private postedConfigMtime: number | null = null;

  constructor(private readonly host: LinkRulesHost) {}

  async post(): Promise<void> {
    const repoGeneration = this.host.repoToken;
    const mtime = await this.configMtime();
    await this.postRules(repoGeneration, mtime);
  }

  /** Runs a refresh, which returns the remotes it read, and posts the rules
   *  again when the git config changed since they were read. */
  async around(refresh: () => Promise<RemotesRead | null>): Promise<void> {
    const repoGeneration = this.host.repoToken;
    // Before the remotes are read: a change that comes after that is then seen by
    // the next refresh. The refresh itself says what is wrong with the repository.
    const mtime = await this.configMtime().catch(() => null);
    const read = await refresh();
    // A repo switch posts the rules itself.
    if (this.host.repoToken !== repoGeneration || mtime === this.postedConfigMtime) return;
    runInBackground(read ? this.postRules(repoGeneration, mtime, read) : this.post(), 'commit link rules');
  }

  /** `mtime`: the config's, from before the remotes were read. */
  private async postRules(repoGeneration: number, mtime: number | null, read?: RemotesRead): Promise<void> {
    const rules = await this.resolve(read);
    // A repo switch during the reads: the old origin's rules must not land
    // after the new repo's.
    if (this.host.repoToken !== repoGeneration) return;
    this.postedConfigMtime = mtime;
    this.host.post({ type: 'setCommitLinkRules', payload: { rules } });
  }

  // Resolve commit-message link rules from settings + the URL of the remote they name, else the main one.
  private async resolve(read?: RemotesRead): Promise<LinkRule[]> {
    const { custom, autoDetect, forgeHosts, remote: chosen } = readCommitLinkSettings();
    let remoteUrl: string | null = null;
    if (autoDetect) {
      try {
        const { remotes, preferredRemote: preferred } = read ?? await this.read();
        const names = remotes.map(r => r.name);
        const name = names.includes(chosen) ? chosen : mainRemote(names, preferred);
        const remote = remotes.find(r => r.name === name);
        if (remote) remoteUrl = webSourceUrl(remote);
      } catch {
        // The remotes can't be read: built-in detection simply yields nothing.
        remoteUrl = null;
      }
    }
    return resolveCommitLinkRules(custom, autoDetect, remoteUrl, forgeHosts);
  }

  private async read(): Promise<RemotesRead> {
    const { gitService } = this.host;
    const [remotes, preferredRemote] = await Promise.all([gitService.remotes(), gitService.preferredRemote()]);
    return { remotes, preferredRemote };
  }

  private async configMtime(): Promise<number | null> {
    const { repoHost } = this.host.gitService;
    const { commonDir } = await repoHost.gitDirs(this.host.repoPath);
    return (await repoHost.stat(repoHost.path.join(commonDir, 'config')))?.mtimeMs ?? null;
  }
}
