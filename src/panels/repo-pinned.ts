import type { ExtensionMessage } from '../utils/message-bus';
import type { PanelContext } from './handlers';

/** What describes the repository on screen: from one the panel has left, it
 *  would show there as the new one's. */
const DESCRIBES_REPO: ReadonlySet<ExtensionMessage['type']> = new Set<ExtensionMessage['type']>([
  'commitDiffData', 'fileDiffData', 'fileLinesData', 'uncommittedDiffData', 'multiCommitFilesData', 'multiCommitFileSectionsData',
  'commitSignatureData', 'signatureStatuses', 'imageData', 'tagDetailsData', 'commitData', 'flowStatus', 'flowBranches',
  'defaultBranch', 'conflictData', 'operationPaused', 'showModal',
]);

/**
 * The panel as the handler of one message sees it: every git command and path
 * of the message stays with the repository it was sent for, though the panel
 * may move to another one while the handler waits (a file of another
 * repository opened in the editor is enough). Without this, the second half of
 * a merge or a stash-and-checkout would run in the wrong repository.
 *
 * Once the panel has moved on, the handler neither changes the view nor posts
 * what describes its own repository; how the operation went is still told.
 *
 * @param pinned The members that belong to the repository.
 * @param left Whether the panel shows another repository by now.
 */
export function pinnedToRepo(panel: PanelContext, pinned: Partial<PanelContext>, left: () => boolean): PanelContext {
  const own: Partial<PanelContext> = {
    ...pinned,
    post: msg => { if (!left() || !DESCRIBES_REPO.has(msg.type)) panel.post(msg); },
    postShowModal: payload => { if (!left()) panel.postShowModal(payload); },
    onPushed: refs => { if (!left()) panel.onPushed(refs); },
    refreshAll: async (scope, options) => { if (!left()) await panel.refreshAll(scope, options); },
  };
  return new Proxy(panel, {
    get(target, key) {
      if (Object.hasOwn(own, key)) return Reflect.get(own, key) as unknown;
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) as unknown : value;
    },
    set(target, key, value) {
      return left() || Reflect.set(target, key, value, target);
    },
  });
}
