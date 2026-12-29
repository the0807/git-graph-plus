<script lang="ts">
  import { syntaxStore } from '../../lib/stores/syntax.svelte';
  import { highlightCode } from '../../lib/utils/code-highlight';
  import { requestGrammar } from '../../lib/utils/grammar-request';
  import { getHighlighter } from '../../lib/utils/highlighter';
  import { ShikiTheme } from '../../lib/utils/shiki-theme.svelte';

  // A code block of a commit message, in the colors its file would have in a diff.

  /** `info` is what follows the opening marks: the language. */
  const { text, info }: { text: string; info: string } = $props();

  const theme = new ShikiTheme();
  // With the code it is of: the component is kept for the next commit's block.
  let highlighted = $state.raw<{ text: string; html: string } | null>(null);

  $effect(() => {
    if (!info) return;
    const code = text;
    let cancelled = false;
    // Read here, so that a change of theme runs this again.
    const options = {
      info, userTheme: syntaxStore.theme, fallbackTheme: theme.current, languages: syntaxStore.languages,
      requestGrammar, stale: () => cancelled,
    };
    getHighlighter()
      .then(h => (cancelled ? null : highlightCode(h, code, options)))
      .then(html => { if (!cancelled) highlighted = html === null ? null : { text: code, html }; })
      // The colors are cosmetic: without them the code stays plain.
      .catch(() => {});
    return () => { cancelled = true; };
  });
</script>

<!-- The HTML is Shiki's tokens, each escaped (highlight-tokens.ts). -->
<pre class="md-code"><code>{#if info && highlighted?.text === text}{@html highlighted.html}{:else}{text}{/if}</code></pre>

<style>
  .md-code {
    margin: 0.3em 0;
    padding: 0.5em 0.7em;
    overflow-x: auto;
    /* Seen on the box of a commit message in any theme, see .md-codespan. */
    background: var(--fill);
    border-radius: var(--radius-control);
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.92em;
  }
</style>
