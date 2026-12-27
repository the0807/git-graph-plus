<script lang="ts">
  import ColorSelect from './ColorSelect.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import type { TagPushPlan } from '../../lib/tag-push-plan.svelte';

  interface Props {
    plan: TagPushPlan;
  }

  let { plan }: Props = $props();
</script>

<!-- The branch TagPushCommits pushes, when several have the commit. Goes below
     TagRemoteSelect: a modal's dropdowns come before its fields and checkboxes. -->
{#if plan.commitsFirst && plan.branch !== undefined && plan.branches.length > 1}
  <div class="modal-form-group">
    <div class="modal-field-label" id="tag-push-branch-label">{t('tagPush.branch')}</div>
    <ColorSelect labelledby="tag-push-branch-label"
      options={plan.branches.map(name => ({ value: name, label: name, color: '' }))}
      value={plan.branch}
      onChange={(v) => { plan.pickBranch(v); }}
      showDot={false}
    />
  </div>
{/if}
