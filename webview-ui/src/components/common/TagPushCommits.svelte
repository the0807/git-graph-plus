<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import type { TagPushPlan } from '../../lib/tag-push-plan.svelte';

  interface Props {
    plan: TagPushPlan;
  }

  let { plan }: Props = $props();
</script>

<!-- For a modal's body, with its other checkboxes; TagPushWarning goes in the footer. -->
{#if plan.branch !== undefined}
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
