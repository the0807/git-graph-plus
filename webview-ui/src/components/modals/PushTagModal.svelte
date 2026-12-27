<script lang="ts">
  import { untrack } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import TagRemoteSelect from '../common/TagRemoteSelect.svelte';
  import { TagRemoteChoice } from '../../lib/tag-remote-choice.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import TagPushBranchSelect from '../common/TagPushBranchSelect.svelte';
  import TagPushCommits from '../common/TagPushCommits.svelte';
  import TagPushWarning from '../common/TagPushWarning.svelte';
  import { TagPushPlan } from '../../lib/tag-push-plan.svelte';
  import { tagRef } from '../../../../src/git/ref-names';
  import type { TagPush } from '../../../../src/git/types';
  import { withRemoteAddress } from '../../lib/remote-address';

  interface Props {
    /** Null pushes every tag. */
    tagName: string | null;
    initialRemote: string;
    onClose: () => void;
    onPush: (push: TagPush) => void;
  }

  let { tagName, initialRemote, onClose, onPush }: Props = $props();
  const choice = new TagRemoteChoice(untrack(() => initialRemote));
  const plan = new TagPushPlan(() => ({
    commit: tagRef(tagName ?? ''), remotes: tagName === null ? [] : choice.targets, remote: choice.remote,
  }));
</script>

<Modal title={tagName === null ? t('pushTag.allTitle') : t('pushTag.title')} {onClose}>
  <p class="modal-desc">{tagName === null ? t('pushTag.allDesc') : t('pushTag.desc')}</p>
  <div class="modal-context-card">
    {#if tagName === null}
      <span class="modal-pill modal-pill--tag"><i class="codicon codicon-tag"></i><span class="modal-pill-text">{t('pushTag.allTags')}</span></span>
    {:else}
      <span use:tooltip={ifCut(tagName)} class="modal-pill modal-pill--tag"><i class="codicon codicon-tag"></i><span class="modal-pill-text">{tagName}</span></span>
    {/if}
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={choice.remote === undefined ? t('fetch.allRemotes') : withRemoteAddress(choice.remote, choice.remote)} class="modal-pill modal-pill--target"><i class="codicon codicon-cloud"></i><span class="modal-pill-text">{choice.remote ?? t('fetch.allRemotes')}</span></span>
  </div>
  <!-- All tags go to one remote at a time. -->
  <TagRemoteSelect {choice} all={tagName !== null} />
  <TagPushBranchSelect {plan} />
  <TagPushCommits {plan} />
  <div class="modal-footer">
    <TagPushWarning {plan} />
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" onclick={() => onPush(plan.payload)}>{t('pushTag.push')}</button>
    </div>
  </div>
</Modal>
