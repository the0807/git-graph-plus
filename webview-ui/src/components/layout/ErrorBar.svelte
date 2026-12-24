<script lang="ts">
  import { bannerSlide } from '../../lib/banner-slide';
  import { t } from '../../lib/i18n/index.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
</script>

<div class="error-bar banner-card" role="alert" transition:bannerSlide>
  <i class="codicon codicon-error error-icon"></i>
  <span class="error-text">{uiStore.errorMessage ?? ''}</span>
  <button class="error-dismiss" onclick={() => uiStore.setError(null)} title={t('common.dismiss')}>
    <i class="codicon codicon-close"></i>
  </button>
</div>

<style>
  .error-bar {
    display: flex;
    align-items: center;
    padding: 7px 8px 7px 12px;
    background: var(--vscode-inputValidation-errorBackground, #5a1d1d);
    border: 1px solid var(--vscode-inputValidation-errorBorder, #be1100);
    gap: 8px;
  }

  .error-icon {
    flex-shrink: 0;
    font-size: 14px;
    color: var(--vscode-errorForeground, #f48771);
  }

  .error-text {
    flex: 1;
    min-width: 0;
    word-break: break-word;
    white-space: pre-wrap;
    line-height: 1.5;
  }

  .error-dismiss {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2px;
    background: none;
    border: none;
    cursor: pointer;
    color: inherit;
    opacity: 0.6;
    border-radius: 3px;
    font-size: 14px;
  }

  .error-dismiss:hover {
    opacity: 1;
    background: var(--vscode-toolbar-hoverBackground, rgba(255,255,255,0.1));
  }
</style>
