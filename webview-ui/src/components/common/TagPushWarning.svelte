<script lang="ts">
  import ModalWarning from './ModalWarning.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import type { TagPushPlan } from '../../lib/tag-push-plan.svelte';

  interface Props {
    plan: TagPushPlan;
  }

  let { plan }: Props = $props();
</script>

{#if plan.missingOn.length > 0 && !plan.commitsFirst}
  <ModalWarning text={t('tagPush.commitNotOnRemote', { remotes: plan.missingOn.map(r => r.remote).join(', ') })} />
{/if}
