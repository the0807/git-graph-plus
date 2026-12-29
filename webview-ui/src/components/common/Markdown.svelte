<script lang="ts">
  import { lexMarkdown } from '../../lib/markdown';
  import MarkdownNode from './MarkdownNode.svelte';

  const { text }: { text: string } = $props();

  const tokens = $derived(lexMarkdown(text));
</script>

<div class="md-root"><MarkdownNode {tokens} /></div>

<style>
  .md-root { white-space: normal; word-break: break-word; }
  .md-root :global(.md-p:first-child) { margin-top: 0; }
  .md-root > :global(:first-child) { margin-top: 0; }
</style>
