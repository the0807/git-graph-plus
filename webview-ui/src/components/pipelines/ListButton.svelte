<script lang="ts" module>
  /** Fold the list away beside a run, bring it back, or go to it from a run
   *  that shows in its place. */
  export type ListAction = 'hide' | 'show' | 'back';
</script>

<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';

  // The button at the top left: above the list, in the column it leaves when
  // folded, or in the header of a run that takes its place.

  let { action, onclick }: { action: ListAction; onclick: () => void } = $props();

  const { icon, label } = $derived({
    hide: { icon: 'layout-sidebar-left', label: t('pipelines.hideList') },
    show: { icon: 'layout-sidebar-left-off', label: t('pipelines.showList') },
    back: { icon: 'arrow-left', label: t('pipelines.back') },
  }[action]);
</script>

<button class="list-btn" aria-label={label} use:tooltip={label} {onclick}><i class="codicon codicon-{icon}"></i></button>

<style>
  .list-btn {
    display: flex;
    flex-shrink: 0;
    padding: 5px;
    background: transparent;
    color: var(--text-secondary);
  }
</style>
