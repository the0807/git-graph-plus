import { isFullHash } from '../git/commit-hash';
import type { GitService } from '../git/git-service';
import { shortRefName } from '../git/ref-names';
import type { WebviewMessage } from '../utils/message-bus';
import { resolveRepoRelativePath } from '../utils/path-validation';
import type { ConflictView } from './conflict-view';
import { MESSAGE_HANDLERS, type PanelContext } from './handlers';
import { HEAD_MOVING, reportErrorOfLeftRepo, reportOperationError } from './operation-error';
import { pinnedToRepo } from './repo-pinned';

/** A full commit hash shortened like git's `%h`, a full tag ref as its tag
 *  name; branch and tag names (and already-short hashes) as they are. */
export const abbrevRef = async (git: GitService, ref: string): Promise<string> =>
  isFullHash(ref) ? git.shortHash(ref) : shortRefName(ref);

/** The panel a message is handled for. */
export interface DispatchPanel extends PanelContext {
  /** Changes on every repo switch. */
  readonly repoToken: number;
  readonly conflicts: ConflictView;
}

/** Run a webview message's handler against the repository the panel shows now,
 *  also once the panel has moved to another. */
export async function dispatchMessage(panel: DispatchPanel, message: WebviewMessage): Promise<void> {
  const { gitService, repoPath, repoToken } = panel;
  const left = () => panel.repoToken !== repoToken;
  const ctx = pinnedToRepo(panel, {
    gitService,
    repoPath,
    abbrev: ref => abbrevRef(gitService, ref),
    resolveRepoRelativePath: (rel, op) => resolveRepoRelativePath(repoPath, rel, op),
  }, left);
  try {
    // Narrowed per message type in the table; TypeScript can't relate the
    // looked-up handler to this message's type, hence the cast.
    const handler = MESSAGE_HANDLERS[message.type] as (ctx: PanelContext, message: WebviewMessage) => Promise<void> | void;
    await handler(ctx, message);
    if (HEAD_MOVING.has(message.type) && !left()) await panel.conflicts.show();
  } catch (err: unknown) {
    if (left()) await reportErrorOfLeftRepo(err, message, { gitService, repoPath }, msg => panel.post(msg));
    else await reportOperationError(panel, err, message);
  }
  // The end of an operation in the repository it left also dismisses the
  // conflict shown for the current one.
  if (left() && message.type !== 'switchRepo') await panel.conflicts.sync();
}
