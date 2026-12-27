<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { bannerSlide } from '../../lib/banner-slide';
  import { t } from '../../lib/i18n/index.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
</script>

<div class="error-bar status-bar" role="alert" transition:bannerSlide>
  <i class="codicon codicon-error error-icon"></i>
  <span class="error-text">{uiStore.errorMessage ?? ''}</span>
  <button class="error-dismiss icon-btn" onclick={() => uiStore.setError(null)} aria-label={t('common.dismiss')} use:tooltip={t('common.dismiss')}>
    <i class="codicon codicon-close"></i>
  </button>
</div>

<style>
  .error-bar {
    --bar-color: var(--status-danger);
    display: flex;
    align-items: flex-start;
    gap: 0.8rem;
    min-height: 3.6rem;
    padding: 0.6rem 0.8rem 0.6rem 1.2rem;
  }

  .error-icon {
    flex-shrink: 0;
    /* In line with the first line of the text. */
    line-height: 2.4rem;
    color: var(--status-danger);
  }

  .error-text {
    flex: 1;
    min-width: 0;
    word-break: break-word;
    white-space: pre-wrap;
    line-height: 1.5;
    padding: 0.2rem 0;
    /* A long one scrolls, so that the graph keeps its room. */
    max-height: 16rem;
    overflow-y: auto;
  }
</style>
