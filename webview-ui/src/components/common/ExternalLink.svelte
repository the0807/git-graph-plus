<script lang="ts">
  import type { Snippet } from 'svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { isHttpUrl } from '../../../../src/utils/http-url';

  /** A link in commit text, opened by the extension in the browser. A
   *  non-http(s) href gets no real href on the DOM, so a middle-click or
   *  "open in new tab" can't reach it either. */
  const { href, children }: { href: string; children: Snippet } = $props();
  const vscode = getVsCodeApi();

  function open(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (isHttpUrl(href)) vscode.postMessage({ type: 'openExternalUrl', payload: { url: href } });
  }
</script>

<a class="commit-link" href={isHttpUrl(href) ? href : undefined} use:tooltip={t('graph.openLink')} onclick={open}>{@render children()}</a>
