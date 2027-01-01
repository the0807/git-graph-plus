<script lang="ts">
  import { untrack } from 'svelte';
  import { surfaceFailure } from '../../webview-ui/src/lib/utils/surface';
  import type { ServerProblem, ServerState } from '../worker/protocol';
  import { text } from '../worker/strings';

  interface Props {
    server: ServerState;
    language: string;
    /** Resolves with why it didn't work. Null: choose again. */
    onChoose(choice: string | null): Promise<ServerProblem | null>;
    onRetry(): void;
    onCopy(command: string): void;
  }

  let { server, language, onChoose, onRetry, onCopy }: Props = $props();

  // A command that doesn't work is there to be corrected.
  let picked = $state(untrack(() => (server.kind === 'paired' ? server.command : server.suggested) ?? ''));
  let connecting = $state(false);
  let failed = $state<ServerProblem | null>(null);
  /** On one line: Windows runs only the first, and a pasted command can be
   *  split, with the mark its shell has for that. */
  const onOneLine = (command: string) => command.replace(/\s*[\\^`]?\r?\n\s*/g, ' ').trim();
  const problem = $derived(failed ?? server.problem ?? null);

  async function choose(choice: string | null) {
    failed = null;
    connecting = true;
    try {
      failed = await onChoose(choice);
    } finally {
      connecting = false;
    }
  }
</script>

{#snippet why({ message, detail, command }: ServerProblem)}
  <div role="alert">
    <p>{message}</p>
    {#if command}
      <p><code>{command}</code></p>
      <p><button type="button" class="secondary" onclick={() => onCopy(command)}>{text('copyCommand', language)}</button></p>
    {/if}
    {#if detail}<pre>{detail}</pre>{/if}
  </div>
{/snippet}

{#snippet connect(choice: string)}
  <button type="button" disabled={connecting || !choice} onclick={() => surfaceFailure(choose(choice))}>
    {text(connecting ? 'connecting' : 'connect', language)}
  </button>
  {#if problem}{@render why(problem)}{/if}
{/snippet}

<div class="picker">
  {#if server.kind === 'paired'}
    <label for="gg-server">{text('serverCommand', language)}</label>
    <p class="hint">{text('serverCommandHint', language, 'ssh -T -o ServerAliveInterval=15 my-server sh')}</p>
    <textarea id="gg-server" rows="4" spellcheck="false" autocapitalize="off" bind:value={picked} disabled={connecting}></textarea>
    {@render connect(onOneLine(picked))}
  {:else if server.chosen !== null}
    {#if problem}{@render why(problem)}{/if}
    <div class="buttons">
      <button type="button" disabled={connecting} onclick={onRetry}>{text('tryAgain', language)}</button>
      <button type="button" class="secondary" disabled={connecting} onclick={() => surfaceFailure(choose(null))}>{text('chooseOtherServer', language)}</button>
    </div>
  {:else if server.aliases.length === 0}
    <p>{text('noSshServers', language)}</p>
    <button type="button" onclick={onRetry}>{text('tryAgain', language)}</button>
  {:else}
    <label for="gg-server">{text('chooseServer', language)}</label>
    <p class="hint">{text('chooseServerHint', language)}</p>
    <select id="gg-server" bind:value={picked} disabled={connecting}>
      <option value="" disabled hidden></option>
      {#each server.aliases as alias (alias)}<option value={alias}>{alias}</option>{/each}
    </select>
    {@render connect(picked)}
  {/if}
</div>

<style>
  /* The page itself doesn't scroll. */
  .picker { max-height: 100vh; overflow-y: auto; padding: 1.2rem 1.6rem; font-size: var(--text-base); overflow-wrap: anywhere; }
  p { margin: 0 0 1.2rem; }
  label { font-weight: 600; }
  .hint { margin-top: 0.4rem; color: var(--vscode-descriptionForeground); }

  select, textarea {
    display: block;
    width: 100%;
    margin-bottom: 1.2rem;
    padding: 0.4rem 0.8rem;
    border: 1px solid var(--vscode-input-border, transparent);
    border-radius: var(--radius-control);
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    font: inherit;
  }

  textarea { resize: vertical; font-family: var(--vscode-editor-font-family, monospace); }

  button {
    padding: 0.4rem 1.2rem;
    border: 0;
    border-radius: var(--radius-control);
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    cursor: pointer;
  }

  button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
  button:disabled { opacity: 0.5; cursor: default; }
  select:focus-visible, textarea:focus-visible, button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }

  .buttons { display: flex; flex-wrap: wrap; gap: 0.8rem; }
  [role=alert] { margin-top: 1.2rem; }

  code, pre { font-family: var(--vscode-editor-font-family, monospace); }

  pre {
    margin: 0 0 1.2rem;
    font-size: var(--text-sm);
    white-space: pre-wrap;
    color: var(--vscode-descriptionForeground);
  }
</style>
