import type { GitService } from '../git/git-service';
import type { BranchData } from '../git/types';
import { mainRemote } from '../git/upstream-ref';
import { resolveCommitLinkRules, webSourceUrl, type LinkRule } from '../git/commit-link-rules';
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

  /** `read`: the remotes, when they were read just now. */
  async post(read?: RemotesRead): Promise<void> {
    const repoGeneration = this.host.repoToken;
    const mtime = await this.configMtime();
    const rules = await this.resolve(read);
    // A repo switch during the reads: the old origin's rules must not land
    // after the new repo's.
    if (this.host.repoToken !== repoGeneration) return;
    this.postedConfigMtime = mtime;
    this.host.post({ type: 'setCommitLinkRules', payload: { rules } });
  }

  /** Whether the git config changed since the rules were read. */
  async outdated(): Promise<boolean> {
    return (await this.configMtime()) !== this.postedConfigMtime;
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
