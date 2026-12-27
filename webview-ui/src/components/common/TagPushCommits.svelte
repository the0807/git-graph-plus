<script lang="ts">
  import ColorSelect from './ColorSelect.svelte';
  import ModalWarning from './ModalWarning.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import type { TagPushPlan } from '../../lib/tag-push-plan.svelte';

  interface Props {
    plan: TagPushPlan;
  }

  let { plan }: Props = $props();
</script>

<!-- For a modal's footer: the option answers the warning, so it stays in view with it. -->
{#if plan.branch !== undefined}
  {#if plan.commitsFirst && plan.branches.length > 1}
    <div class="modal-form-group">
      <div class="modal-field-label">{t('tagPush.branch')}</div>
      <ColorSelect
        options={plan.branches.map(name => ({ value: name, label: name, color: '' }))}
        value={plan.branch}
        onChange={(v) => { plan.pickBranch(v); }}
        showDot={false}
      />
    </div>
  {/if}
  <div class="modal-form-group">
    <label class="modal-checkbox">
      <input type="checkbox" bind:checked={plan.commitsFirstChecked} />
      <!-- Another branch than the one checked out is named. -->
      <span>{plan.branch === branchStore.currentBranch?.name
        ? t('tagPush.commitsFirst', { count: plan.missingOn[0].commits })
        : t('tagPush.commitsFirstOf', { branch: plan.branch, count: plan.missingOn[0].commits })}</span>
    </label>
  </div>
{/if}
{#if plan.missingOn.length > 0 && !plan.commitsFirst}
  <ModalWarning text={t('tagPush.commitNotOnRemote', { remotes: plan.missingOn.map(r => r.remote).join(', ') })} />
{/if}
