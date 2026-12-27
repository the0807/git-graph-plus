<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import StatusBar from './StatusBar.svelte';

  // Says what the graph shows other than its usual self, and ends it: a pinned
  // commit, a file's history.

  interface Props {
    icon: 'pin' | 'history';
    title: string;
    /** Which commit or file. */
    text: string;
    onClear: () => void;
    /** What goes before the Clear button. */
    children?: Snippet;
  }

  let { icon, title, text, onClear, children }: Props = $props();
</script>

<StatusBar class="graph-banner" tone="info" {icon} {title} detailText={text}>
  {#snippet detail()}{text}{/snippet}
  {#snippet actions()}
    {@render children?.()}
    <button class="banner-btn banner-clear" onclick={onClear}>{t('graph.clearPinned')}</button>
  {/snippet}
</StatusBar>
