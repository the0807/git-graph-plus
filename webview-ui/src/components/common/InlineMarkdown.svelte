<script lang="ts">
  import type { InlineNode } from '../../lib/inline-markdown';
  import LinkifiedText from './LinkifiedText.svelte';
  import ExternalLink from './ExternalLink.svelte';
  import Self from './InlineMarkdown.svelte';

  // `plain`: inside a link, so text must not be linkified again (no nested <a>).
  const { nodes, plain = false }: { nodes: InlineNode[]; plain?: boolean } = $props();
</script>

{#each nodes as node}{#if node.type === 'text'}{#if plain}{node.text}{:else}<LinkifiedText text={node.text} />{/if}{:else if node.type === 'code'}<code class="md-codespan">{node.text}</code>{:else if node.type === 'link'}<ExternalLink href={node.href}><Self nodes={node.children} plain /></ExternalLink>{:else if node.type === 'strong'}<strong><Self nodes={node.children} {plain} /></strong>{:else if node.type === 'em'}<em><Self nodes={node.children} {plain} /></em>{:else}<del><Self nodes={node.children} {plain} /></del>{/if}{/each}

<style>
  /* Inline in a graph row: no vertical padding, which would grow the row. */
  .md-codespan { padding: 0 0.3em; }
</style>
