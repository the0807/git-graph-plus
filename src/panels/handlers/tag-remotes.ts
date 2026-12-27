import type { TagPush } from '../../git/types';
import { assertPushed } from '../../git/git-push';
import { tagRef } from '../../git/ref-names';
import { errorMessageOf } from '../../utils/error-message';
import { t } from '../../utils/l10n';
import type { PanelContext } from './context';

/** Push the picked branch up to the tag's commit, when the push asks for it.
 *  Fails when the branch couldn't be pushed. */
export async function pushCommitsOfTag(ctx: PanelContext, name: string, push: TagPush): Promise<void> {
  if (!('commitsFirst' in push)) return;
  const { branch, toUpstream } = push.commitsFirst;
  // The commit itself: a branch can't be on an annotated tag's object.
  assertPushed(await ctx.gitService.pushCommit(`${tagRef(name)}^{commit}`, toUpstream ? undefined : push.remote, { branch }));
  ctx.onPushed([tagRef(name)]);
}

/** Push a tag to `remote`, or to every remote without one. */
export async function pushTagTo(ctx: PanelContext, name: string, { remote }: TagPush): Promise<void> {
  if (remote) await ctx.gitService.pushTag(name, remote);
  else await ctx.gitService.pushTagToAllRemotes(name);
  ctx.onPushed([tagRef(name)]);
}

/** Push the tag just created. A failure is only told, as the tag exists;
 *  without its commits the tag isn't pushed. Returns whether the tag was. */
export async function pushNewTag(ctx: PanelContext, name: string, push: TagPush): Promise<boolean> {
  let failedMessage: 'pushCommitsBeforeTagFailed' | 'pushTagAfterCreateFailed' = 'pushCommitsBeforeTagFailed';
  try {
    await pushCommitsOfTag(ctx, name, push);
    failedMessage = 'pushTagAfterCreateFailed';
    await pushTagTo(ctx, name, push);
    return true;
  } catch (err) {
    ctx.post({ type: 'error', payload: { message: t(failedMessage, name, errorMessageOf(err)) } });
    return false;
  }
}
