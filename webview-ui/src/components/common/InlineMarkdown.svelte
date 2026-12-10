<script lang="ts">
  import type { InlineNode } from '../../lib/inline-markdown';
  import LinkifiedText from './LinkifiedText.svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import Self from './InlineMarkdown.svelte';

  // `plain`: inside a link, so text must not be linkified again (no nested <a>).
  const { nodes, plain = false }: { nodes: InlineNode[]; plain?: boolean } = $props();
  const vscode = getVsCodeApi();

  function open(e: MouseEvent, url: string) {
    e.preventDefault();
    e.stopPropagation();
    vscode.postMessage({ type: 'openExternalUrl', payload: { url } });
  }
</script>

{#each nodes as node}{#if node.type === 'text'}{#if plain}{node.text}{:else}<LinkifiedText text={node.text} />{/if}{:else if node.type === 'code'}<code class="md-codespan">{node.text}</code>{:else if node.type === 'link'}<a
      class="commit-link"
      href={node.href}
      use:tooltip={t('graph.openLink')}
      onclick={(e) => open(e, node.href)}
    ><Self nodes={node.children} plain /></a>{:else if node.type === 'strong'}<strong><Self nodes={node.children} {plain} /></strong>{:else if node.type === 'em'}<em><Self nodes={node.children} {plain} /></em>{:else}<del><Self nodes={node.children} {plain} /></del>{/if}{/each}

<style>
  .md-codespan {
    padding: 0 0.3em;
    background: var(--vscode-textCodeBlock-background, var(--vscode-editor-background));
    border-radius: 3px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.92em;
  }
  /* same as LinkifiedText.svelte - Svelte scoped CSS prevents sharing */
  .commit-link { color: var(--vscode-textLink-foreground); text-decoration: none; cursor: pointer; }
  .commit-link:hover { text-decoration: underline; color: var(--vscode-textLink-activeForeground); }
  .commit-link:focus { outline: none; }
  .commit-link:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; border-radius: 2px; }
</style>
