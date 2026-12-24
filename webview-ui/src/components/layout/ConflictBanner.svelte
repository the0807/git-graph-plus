<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { bannerSlide } from '../../lib/banner-slide';
  import { conflictOpLabel } from '../../lib/conflict-op-label';
  import { t } from '../../lib/i18n/index.svelte';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import type { ConflictFileStatus, ConflictSource, OperationType } from '../../lib/types';
  import { getVsCodeApi } from '../../lib/vscode-api';

  // The files in conflict, and continuing or aborting what they stopped.

  interface Props {
    conflict: { operation: ConflictSource; files: ConflictFileStatus[] };
    /** The continue or abort under way. */
    pending: { kind: 'continue' | 'abort' } | null;
    onContinue: (operation: OperationType) => void;
  }

  let { conflict, pending, onContinue }: Props = $props();

  const vscode = getVsCodeApi();
</script>

<div class="conflict-banner banner-card" transition:bannerSlide>
  <div class="conflict-header">
    <div class="conflict-info">
      <i class="codicon codicon-warning conflict-icon"></i>
      <span class="conflict-title">
        <strong>{t('conflict.banner.title', { operation: conflictOpLabel(conflict.operation) })}</strong>
      </span>
      <span class="conflict-count">{t('conflict.banner.resolved', { resolved: conflict.files.filter(f => f.resolved).length, total: conflict.files.length })}</span>
    </div>
    <!-- Local changes have no operation to abort or continue: the banner
         closes once every file is staged. -->
    {#if conflict.operation !== 'local-changes'}
    {@const operation = conflict.operation}
    <div class="conflict-actions">
      <button class="banner-btn danger" disabled={!!pending} aria-busy={pending?.kind === 'abort'} onclick={() => { modalStore.openAbortConfirm(operation); }}>
        {#if pending?.kind === 'abort'}<span class="spinner banner-spinner"></span>{:else}<i class="codicon codicon-discard"></i>{/if} {t('conflict.abort')}
      </button>
      <button class="banner-btn success" disabled={!!pending || conflict.files.some(f => !f.resolved)} aria-busy={pending?.kind === 'continue'} onclick={() => onContinue(operation)}>
        {#if pending?.kind === 'continue'}<span class="spinner banner-spinner"></span>{:else}<i class="codicon codicon-check"></i>{/if} {t('conflict.banner.resolve')}
      </button>
    </div>
    {/if}
  </div>
  <div class="conflict-files">
    {#each conflict.files as file}
      <!-- Separate sibling buttons: a button must not contain another
           interactive element (screen readers lose it, and Enter on the
           inner one also fired the outer "open file"). -->
      <div class="conflict-file-row" class:resolved={file.resolved}>
        <button class="conflict-file" onclick={() => vscode.postMessage({ type: 'openConflictFile', payload: { file: file.path } })}>
          {#if file.resolved}
            <i class="codicon codicon-check conflict-file-status resolved-icon"></i>
          {:else}
            <i class="codicon codicon-warning conflict-file-status unresolved-icon"></i>
          {/if}
          <span class="conflict-file-path">
            {#if file.path.includes('/')}
              <span class="conflict-file-dir">{file.path.substring(0, file.path.lastIndexOf('/') + 1)}</span>{file.path.substring(file.path.lastIndexOf('/') + 1)}
            {:else}
              {file.path}
            {/if}
          </span>
        </button>
        {#if !file.resolved}
          <button type="button" class="conflict-stage-hint" aria-label={t('conflict.markResolved')} onclick={() => vscode.postMessage({ type: 'stageFile', payload: { file: file.path } })} use:tooltip={t('conflict.markResolved')}>
            <i class="codicon codicon-check"></i>
          </button>
        {/if}
        <!-- Mouse shortcut for the same action as the row button; kept out of
             the tab order and the accessibility tree to avoid a duplicate. -->
        <button type="button" class="conflict-open-icon" tabindex="-1" aria-hidden="true" onclick={() => vscode.postMessage({ type: 'openConflictFile', payload: { file: file.path } })} use:tooltip={t('conflict.openFile')}>
          <i class="codicon codicon-go-to-file"></i>
        </button>
      </div>
    {/each}
  </div>
</div>

<style>
  /* ---- Conflict banner ---- */
  .conflict-banner {
    background: color-mix(in srgb, var(--status-warning) 6%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-warning) 25%, transparent);
  }

  .conflict-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 14px;
  }

  .conflict-info {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .conflict-icon {
    color: var(--status-warning);
    font-size: 14px;
  }

  .conflict-title {
    color: var(--text-primary);
    font-size: 13px;
  }

  .conflict-title strong {
    text-transform: capitalize;
  }

  .conflict-count {
    font-size: 12px;
    background: color-mix(in srgb, var(--status-warning) 15%, transparent);
    padding: 1px 6px;
    border-radius: 8px;
    color: var(--status-warning);
  }

  .conflict-actions {
    display: flex;
    gap: 6px;
    flex-shrink: 0;
  }

  .conflict-files {
    display: flex;
    flex-direction: column;
    padding: 0 14px 8px;
    gap: 1px;
    max-height: 220px;
    overflow-y: auto;
  }

  .conflict-file {
    display: flex;
    align-items: center;
    gap: 8px;
    /* Right padding comes from the row, after the sibling action buttons. */
    padding: 4px 0 4px 8px;
    background: transparent;
    border: none;
    border-radius: 4px;
    color: var(--text-primary);
    font-size: 13px;
    font-family: inherit;
    cursor: pointer;
    flex: 1;
    min-width: 0;
    text-align: left;
  }

  .conflict-file-status {
    font-size: 12px;
    width: 16px;
    height: 16px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 3px;
    flex-shrink: 0;
  }

  .unresolved-icon {
    color: var(--status-warning);
    background: color-mix(in srgb, var(--status-warning) 15%, transparent);
  }

  .conflict-file-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-right: 8px;
    border-radius: 4px;
  }

  .conflict-file-row:hover {
    background: color-mix(in srgb, var(--status-warning) 8%, transparent);
  }

  .conflict-file-row.resolved {
    opacity: 0.6;
  }

  .conflict-stage-hint {
    display: inline-flex;
    opacity: 0;
    padding: 1px 4px;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: var(--status-success);
    cursor: pointer;
    flex-shrink: 0;
    font-size: 13px;
    font-family: inherit;
  }

  .conflict-file-row:hover .conflict-stage-hint,
  .conflict-file-row:focus-within .conflict-stage-hint {
    opacity: 1;
  }

  .conflict-stage-hint:hover {
    background: color-mix(in srgb, var(--status-success) 20%, transparent);
  }

  .resolved-icon {
    color: var(--status-success);
    background: color-mix(in srgb, var(--status-success) 15%, transparent);
  }

  .conflict-file-path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .conflict-file-dir {
    color: var(--text-secondary);
  }

  .conflict-open-icon {
    display: inline-flex;
    opacity: 0;
    padding: 0;
    border: none;
    background: transparent;
    font-size: 14px;
    color: var(--text-secondary);
    cursor: pointer;
    flex-shrink: 0;
  }

  .conflict-file-row:hover .conflict-open-icon,
  .conflict-file-row:focus-within .conflict-open-icon {
    opacity: 1;
  }
</style>
