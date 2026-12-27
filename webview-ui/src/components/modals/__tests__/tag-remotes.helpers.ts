import { tick } from 'svelte';
import { fireEvent } from '@testing-library/svelte';
import { replyToLatest, settle } from '../../../__tests__/host-reply';
import { branchStore } from '../../../lib/stores/branches.svelte';

/** Remotes of these names, with `main` checked out and pushed to `pushRemote`. */
export function setRemotes(names: string[], pushRemote?: string, upstream?: string): void {
  branchStore.setData({
    head: { detached: false, hash: '' }, tags: [], stashes: [], worktrees: [],
    branches: [{ name: 'main', current: true, ahead: 0, behind: 0, hash: 'abc', pushRemote, upstream }],
    remotes: names.map(name => ({ name, fetchUrl: '', pushUrl: '' })),
  });
}

/** Pick the option labelled `label` in the modal's dropdown. */
export async function pickRemote(container: HTMLElement, label: string): Promise<void> {
  await fireEvent.click(container.querySelector('.color-select-btn')!);
  await fireEvent.click([...container.querySelectorAll('.color-select-option')].find(o => o.textContent?.includes(label))!);
}

/** Answer the last question whether the remotes have the tag's commit: how
 *  many commits each lacks, and the local branches with it. */
export async function answerPushCheck(missing: Record<string, number>, branches: string[]): Promise<void> {
  await tick();
  replyToLatest('checkTagPush', 'tagPushCheck', { missingOn: Object.entries(missing).map(([remote, commits]) => ({ remote, commits })), branches });
  await settle();
}
