<script lang="ts">
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import type { BisectState } from '../../lib/types';
  import StatusBar from '../layout/StatusBar.svelte';

  interface Props {
    state: BisectState;
    onReset: () => void;
  }

  let { state, onReset }: Props = $props();

  const vscode = getVsCodeApi();

  // The commit on screen, not HEAD: a second click before the banner updates
  // would mark the next commit, which nobody tested yet.
  const tested = $derived(state.phase === 'testing' ? { ref: state.current } : {});

  function markGood() {
    vscode.postMessage({ type: 'bisectGood', payload: tested });
  }

  function markBad() {
    vscode.postMessage({ type: 'bisectBad', payload: tested });
  }

  function skip() {
    vscode.postMessage({ type: 'bisectSkip', payload: tested });
  }

  const hash = $derived(state.phase === 'found' ? shortHash(state.culprit) : state.phase === 'testing' ? shortHash(state.current) : '');
  // The hash stands out in the question, wherever the language puts it.
  const question = $derived(t('bisect.banner.question', { hash: '\n' }).split('\n'));
  const remaining = $derived(state.phase === 'testing' ? t('bisect.banner.remaining', { count: state.steps }) : '');
  const detailText = $derived(state.phase === 'found' ? state.subject : `${question.join(hash)} ${remaining}`);
</script>

{#snippet found()}
  <span class="bisect-culprit"><span class="bisect-hash">{hash}</span> <span class="bisect-summary">{state.phase === 'found' ? state.subject : ''}</span></span>
{/snippet}

{#snippet asked()}
  {question[0]}<span class="bisect-hash">{hash}</span>{question[1]} <span class="bisect-remaining">{remaining}</span>
{/snippet}

<StatusBar
  class="bisect-banner {state.phase === 'found' ? 'finished' : ''}"
  tone={state.phase === 'found' ? 'success' : 'info'}
  icon="search"
  title={state.phase === 'found' ? t('bisect.banner.found') : t('bisect.banner.title')}
  detail={state.phase === 'found' ? found : state.phase === 'testing' ? asked : undefined}
  {detailText}
>
  {#snippet actions()}
    <button class="banner-btn bisect-reset" class:quiet={state.phase !== 'found'} onclick={onReset}>
      {t('bisect.banner.reset')}
    </button>
    {#if state.phase !== 'found'}
      <button class="banner-btn" onclick={skip}>
        {t('bisect.banner.skip')}
      </button>
      <button class="banner-btn danger" onclick={markBad}>
        <i class="codicon codicon-close"></i>
        {t('bisect.banner.bad')}
      </button>
      <button class="banner-btn success" onclick={markGood}>
        <i class="codicon codicon-check"></i>
        {t('bisect.banner.good')}
      </button>
    {/if}
  {/snippet}
</StatusBar>

<style>
  .bisect-hash {
    font-family: var(--vscode-editor-font-family, monospace);
    font-weight: 600;
    color: var(--text-primary);
  }
</style>
