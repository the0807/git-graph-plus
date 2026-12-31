import { describe, it, expect, vi, type Mock } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import AbortConfirmModal from '../AbortConfirmModal.svelte';
import AddRemoteModal from '../AddRemoteModal.svelte';
import CancelPipelineModal from '../CancelPipelineModal.svelte';
import ChangeJobModal from '../ChangeJobModal.svelte';
import RerunPipelineModal from '../RerunPipelineModal.svelte';
import DeleteBranchModal from '../DeleteBranchModal.svelte';
import DeleteRemoteBranchModal from '../DeleteRemoteBranchModal.svelte';
import DeleteRemoteTagModal from '../DeleteRemoteTagModal.svelte';
import DeleteTagModal from '../DeleteTagModal.svelte';
import FastForwardModal from '../FastForwardModal.svelte';
import FetchModal from '../FetchModal.svelte';
import FlowFinishModal from '../FlowFinishModal.svelte';
import FlowInitModal from '../FlowInitModal.svelte';
import FlowStartModal from '../FlowStartModal.svelte';
import NoRemotesErrorModal from '../NoRemotesErrorModal.svelte';
import PullModal from '../PullModal.svelte';
import PushTagModal from '../PushTagModal.svelte';
import RemoveWorktreeModal from '../RemoveWorktreeModal.svelte';
import ResetModal from '../ResetModal.svelte';
import RevertModal from '../RevertModal.svelte';
import StashApplyModal from '../StashApplyModal.svelte';
import StashBranchModal from '../StashBranchModal.svelte';
import StashDropModal from '../StashDropModal.svelte';
import StashRestoreModal from '../StashRestoreModal.svelte';
import StashSaveModal from '../StashSaveModal.svelte';
import WorktreeBlockedModal from '../WorktreeBlockedModal.svelte';
import TagDetailsModal from '../TagDetailsModal.svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import { CLASSIC_FLOW } from '../../../__tests__/flow-config';

// What every modal shares, checked once for all of them: a new modal gets a
// row here instead of its own copy of these tests.

const remotes = [{ name: 'origin' }, { name: 'upstream' }];

type Mount = (onClose: Mock, action: Mock) => { container: HTMLElement };

const SAFE: Record<string, Mount> = {
  AddRemote: (onClose, action) => render(AddRemoteModal, { remotes: [{ name: 'origin' }], onClose, onAdd: action }),
  FastForward: (onClose, action) => render(FastForwardModal, { localBranch: 'main', remote: 'origin/main', isCurrentBranch: true, onClose, onConfirm: action }),
  Fetch: (onClose, action) => render(FetchModal, { remotes, initialRemote: 'origin', onClose, onFetch: action }),
  FlowInit: (onClose, action) => render(FlowInitModal, { onClose, onInit: action }),
  FlowStart: (onClose, action) => render(FlowStartModal, { flowType: 'feature', prefix: 'feature/', baseBranch: 'develop', onClose, onStart: action }),
  NoRemotesError: (onClose, action) => render(NoRemotesErrorModal, { onClose, onAddRemote: action }),
  Pull: (onClose, action) => render(PullModal, { upstream: 'origin/main', branch: 'main', onClose, onPull: action }),
  PushTag: (onClose, action) => render(PushTagModal, { tagName: 'v1', initialRemote: 'origin', onClose, onPush: action }),
  RerunPipeline: (onClose, action) => render(RerunPipelineModal, { run: run(1), forge: 'github', scopes: ['all'], failed: 0, total: 1, onClose, onConfirm: action }),
  RerunJob: (onClose, action) => render(ChangeJobModal, { run: run(1), forge: 'github', job: { id: '5', name: 'test' }, action: 'rerun', onClose, onConfirm: action }),
  Revert: (onClose, action) => render(RevertModal, { commit: { hash: 'abcdef1234567890', abbreviatedHash: 'abcdef1', subject: '' }, branch: 'main', onClose, onRevert: action }),
  StartJob: (onClose, action) => render(ChangeJobModal, { run: run(1), forge: 'gitlab', job: { id: '5', name: 'test' }, action: 'start', onClose, onConfirm: action }),
  StashApply: (onClose, action) => render(StashApplyModal, { index: 0, message: 'WIP', drop: false, targetBranch: 'main', onClose, onApply: action }),
  StashBranch: (onClose, action) => render(StashBranchModal, { index: 0, message: 'WIP', onClose, onCreate: action }),
  StashSave: (onClose, action) => render(StashSaveModal, { onClose, onSave: action }),
  WorktreeBlocked: (onClose, action) => render(WorktreeBlockedModal, { branches: [{ ref: 'feature/x', path: '/wt', displayPath: '/wt', isMain: false }], onCopyPath: () => {}, onReveal: () => {}, onClose, onOpenInNewWindow: action }),
};

/** Their action loses something: a `.danger-btn` confirms them. */
const DESTRUCTIVE: Record<string, Mount> = {
  AbortConfirm: (onClose, action) => render(AbortConfirmModal, { operation: 'rebase', onClose, onConfirm: action }),
  CancelJob: (onClose, action) => render(ChangeJobModal, { run: run(1), forge: 'gitlab', job: { id: '5', name: 'test' }, action: 'cancel', onClose, onConfirm: action }),
  CancelPipeline: (onClose, action) => render(CancelPipelineModal, { run: run(1, { state: 'running' }), onClose, onConfirm: action }),
  DeleteBranch: (onClose, action) => render(DeleteBranchModal, { branchName: 'feature/x', onClose, onDelete: action }),
  DeleteRemoteBranch: (onClose, action) => render(DeleteRemoteBranchModal, { remote: 'origin', branchName: 'feat', onClose, onDelete: action }),
  DeleteRemoteTag: (onClose, action) => render(DeleteRemoteTagModal, { tagName: 'v1', onClose, onDelete: action }),
  DeleteTag: (onClose, action) => render(DeleteTagModal, { tagName: 'v1', onClose, onDelete: action }),
  FlowFinish: (onClose, action) => render(FlowFinishModal, { flowType: 'feature', branchName: 'feature/login', config: CLASSIC_FLOW, topic: CLASSIC_FLOW.topics.feature!, onClose, onFinish: action }),
  RemoveWorktree: (onClose, action) => render(RemoveWorktreeModal, { path: '/repo/wt-feat', branch: 'feat/x', onClose, onRemove: action }),
  Reset: (onClose, action) => render(ResetModal, { hash: 'abcdef1234567890', branchName: 'main', defaultMode: 'hard', onClose, onConfirm: action }),
  StashDrop: (onClose, action) => render(StashDropModal, { index: 0, message: 'WIP', onClose, onDrop: action }),
  StashRestore: (onClose, action) => render(StashRestoreModal, { index: 0, message: 'WIP', paths: ['a.ts'], onClose, onRestore: action }),
};

describe('every modal', () => {
  it.each(Object.entries({ ...SAFE, ...DESTRUCTIVE }))('%s: the cancel button closes without running the action', async (_name, mount) => {
    const onClose = vi.fn();
    const action = vi.fn();
    const { container } = mount(onClose, action);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.form-actions button')!);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(action).not.toHaveBeenCalled();
  });

  it.each(Object.entries(DESTRUCTIVE))('%s: Enter does not run the action, only a click on its danger button', async (_name, mount) => {
    const action = vi.fn();
    const { container } = mount(vi.fn(), action);
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(document.activeElement).toBe(dialog);
    await fireEvent.keyDown(dialog, { key: 'Enter' });
    expect(action).not.toHaveBeenCalled();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.form-actions .danger-btn')!);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('TagDetails, which runs nothing, closes with its one button', async () => {
    const onClose = vi.fn();
    const { container } = render(TagDetailsModal, { name: 'v1', onClose });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.form-actions button')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
