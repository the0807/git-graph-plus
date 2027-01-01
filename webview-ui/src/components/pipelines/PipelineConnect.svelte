<script lang="ts">
  import { onMount } from 'svelte';
  import type { LoginOffer } from '../../../../src/pipelines/types';
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { pipelineStore } from '../../lib/stores/pipelines.svelte';
  import { onHostMessage } from '../../lib/utils/host-request';
  import { getVsCodeApi } from '../../lib/vscode-api';

  // How to sign in to the forge: with VS Code's account where it has one, else
  // with the forge's own program.

  interface Props {
    host: string;
    webUrl: string;
    login: LoginOffer;
    /** Only this is missing: what else is there needs no login. */
    missing?: 'log' | 'jobs';
  }

  let { host, webUrl, login, missing }: Props = $props();

  const vscode = getVsCodeApi();
  const cliName = $derived(login.cli.name === 'gh' ? 'GitHub CLI' : 'GitLab CLI');

  // Until the host answers, with pipelines or an error.
  let checking = $state(false);
  $effect(() => {
    void pipelineStore.data;
    checking = false;
  });
  onMount(() => onHostMessage(msg => {
    if (msg.type === 'error' && msg.payload.source === 'connectPipelines') checking = false;
  }));

  function connect(how: 'sign-in' | 'install' | 'login' | 'retry') {
    checking = how === 'retry';
    vscode.postMessage({ type: 'connectPipelines', payload: { how } });
  }

  const copy = (text: string) => vscode.postMessage({ type: 'copyToClipboard', payload: { text } });
</script>

{#snippet command(text: string, how: 'install' | 'login')}
  <div class="command motion-content">
    <code>{text}</code>
    <button class="small" aria-label={t('pipelines.copyCommand')} use:tooltip={t('pipelines.copyCommand')} onclick={() => copy(text)}><i class="codicon codicon-copy"></i></button>
    {#if login.canRunInTerminal}
      <button class="small" onclick={() => connect(how)}><i class="codicon codicon-terminal"></i> {t('pipelines.runInTerminal')}</button>
    {/if}
  </div>
{/snippet}

{#snippet check()}
  <button class="small" disabled={checking} onclick={() => connect('retry')}>
    {#if checking}<span class="spinner"></span>{:else}<i class="codicon codicon-refresh"></i>{/if} {t('pipelines.checkAgain')}
  </button>
{/snippet}

{#snippet browser()}
  <button class="small" onclick={() => vscode.postMessage({ type: 'openExternalUrl', payload: { url: webUrl } })}>
    <i class="codicon codicon-link-external"></i> {t('pipelines.openInBrowser')}
  </button>
{/snippet}

<div class="connect">
  <div class="connect-box">
    <i class="codicon codicon-{missing ? 'account' : 'plug'} big"></i>
    <h2>{missing ? t(`pipelines.${missing}NeedsLogin`) : t('pipelines.connectTitle', { host })}</h2>
    {#if !missing}<p>{t('pipelines.connectDesc')}</p>{/if}
    {#if login.canSignIn}
      <div class="actions">
        <button class="primary small" onclick={() => connect('sign-in')}><i class="codicon codicon-github"></i> {t('pipelines.signInGithub')}</button>
        {@render browser()}
      </div>
      {#if login.cli.installed}
        <p class="or">{t('pipelines.orCli', { cli: cliName })}</p>
        {@render command(login.cli.login, 'login')}
        {@render check()}
      {/if}
    {:else}
      <ol>
        {#if !login.cli.installed}
          <li>
            {t('pipelines.installCli', { cli: cliName })}
            {#if login.cli.install}
              {@render command(login.cli.install, 'install')}
            {:else}
              <div class="command"><button class="small" onclick={() => connect('install')}><i class="codicon codicon-link-external"></i> {t('pipelines.openDownload')}</button></div>
            {/if}
          </li>
        {/if}
        <li>{t('pipelines.signIn')} {@render command(login.cli.login, 'login')}</li>
      </ol>
      <div class="actions">{@render check()} {@render browser()}</div>
    {/if}
  </div>
</div>

<style>
  .connect {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    overflow: auto;
  }

  .connect-box {
    margin: auto;
    padding: 2.4rem;
    width: 56rem;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.2rem;
    text-align: center;
  }

  .codicon.big { font-size: 3.4rem; color: var(--text-secondary); }
  h2 { font-size: var(--text-lg); font-weight: 600; }
  p { color: var(--text-secondary); }
  .or { margin-top: 1rem; font-size: var(--text-sm); }
  .actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.8rem; margin-top: 0.4rem; }

  ol {
    align-self: stretch;
    padding-left: 2rem;
    display: flex;
    flex-direction: column;
    gap: 1.2rem;
    text-align: left;
  }

  .command {
    align-self: stretch;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin-top: 0.5rem;
  }

  code {
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    padding: 0.4rem 0.9rem;
    border-radius: var(--radius-control);
    background: var(--input-bg);
    border: 1px solid var(--border-color);
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: var(--text-sm);
    white-space: nowrap;
    text-align: left;
  }

  .small {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    white-space: nowrap;
  }
</style>
