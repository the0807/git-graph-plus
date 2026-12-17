<script lang="ts">
  import { linkify } from '../../lib/linkify';
  import { commitLinkRulesStore } from '../../lib/stores/commit-link-rules.svelte';
  import ExternalLink from './ExternalLink.svelte';

  const { text }: { text: string } = $props();

  const segments = $derived(linkify(text, commitLinkRulesStore.rules));
</script>

{#each segments as seg}{#if 'url' in seg}<ExternalLink href={seg.url}>{seg.text}</ExternalLink>{:else}{seg.text}{/if}{/each}
