<script lang="ts">
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { arrivalFade } from '../../lib/arrival-fade';
  import { conflictOpLabel } from '../../lib/conflict-op-label';
  import { foldSlide } from '../../lib/fold-slide';
  import { t } from '../../lib/i18n/index.svelte';
  import type { ConflictFileStatus, ConflictSource, OperationType } from '../../lib/types';
  import { followReorder } from '../../lib/utils/reorder-motion.svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import FileIcon from '../common/FileIcon.svelte';
  import OperationActions from './OperationActions.svelte';
  import StatusBar from './StatusBar.svelte';

  // The files in conflict, and continuing or aborting what they stopped.

  interface Props {
    conflict: { operation: ConflictSource; files: ConflictFileStatus[] };
    /** The continue or abort under way. */
    pending: { kind: 'continue' | 'abort' } | null;
    onContinue: (operation: OperationType) => void;
  }

  let { conflict, pending, onContinue }: Props = $props();

  const vscode = getVsCodeApi();

  const listId = $props.id();
  const resolved = $derived(conflict.files.filter(f => f.resolved).length);
  const total = $derived(conflict.files.length);
  const allResolved = $derived(resolved === total);
  // What is left to do comes first.
  const files = $derived([...conflict.files.filter(f => !f.resolved), ...conflict.files.filter(f => f.resolved)]);

  // Open while a file is left, folded once none is. The user's own choice holds
  // until that changes.
  let choice = $state<{ allResolved: boolean; open: boolean } | null>(null);
  const open = $derived(choice?.allResolved === allResolved ? choice.open : !allResolved);

  let list = $state<HTMLElement>();
  followReorder({ list: () => list, ids: () => files.map(f => f.path), still: () => null });

  function openFile(file: string) {
    vscode.postMessage({ type: 'openConflictFile', payload: { file } });
  }
</script>

{#snippet progress()}
  <button type="button" class="conflict-toggle" aria-expanded={open} aria-controls={listId} onclick={() => { choice = { allResolved, open: !open }; }}>
    <span class="truncate">{allResolved ? t('conflict.banner.files', { count: total }) : t('conflict.banner.resolved', { resolved, total })}</span>
    <i class="codicon codicon-chevron-down motion-turn"></i>
  </button>
{/snippet}

{#snippet operationActions()}
  <!-- Local changes have no operation to abort or continue: the banner
       closes once every file is staged. -->
  {#if conflict.operation !== 'local-changes'}
    <OperationActions
      operation={conflict.operation}
      {pending}
      {onContinue}
      ready={allResolved}
      continueLabel={allResolved ? t('conflict.banner.continue', { operation: conflictOpLabel(conflict.operation) }) : undefined}
    />
  {/if}
{/snippet}

<StatusBar
  class="conflict-banner"
  tone={allResolved ? 'success' : 'warning'}
  icon={allResolved ? 'check' : 'warning'}
  title={allResolved ? t('conflict.banner.allResolved') : t('conflict.banner.title', { operation: conflictOpLabel(conflict.operation) })}
  detail={progress}
  actions={conflict.operation === 'local-changes' ? undefined : operationActions}
>
  <div id={listId}>
    {#if open}
      <div class="conflict-files" bind:this={list} transition:foldSlide>
        {#each files as file (file.path)}
          {@const name = file.path.lastIndexOf('/') + 1}
          <!-- Separate sibling buttons: a button must not contain another
               interactive element (screen readers lose it, and Enter on the
               inner one also fired the outer "open file"). -->
          <div class="conflict-file-row" class:resolved={file.resolved}>
            <button type="button" class="conflict-file" onclick={() => openFile(file.path)}>
              <FileIcon path={file.path} />
              <span class="truncate" use:tooltip={ifCut(file.path)}><span class="conflict-file-dir">{file.path.slice(0, name)}</span>{file.path.slice(name)}</span>
            </button>
            {#if !file.resolved}
              <!-- The same as the name does; kept out of the tab order and the
                   accessibility tree to avoid a duplicate. -->
              <button type="button" class="banner-btn quiet" tabindex="-1" aria-hidden="true" onclick={() => openFile(file.path)}>
                <i class="codicon codicon-go-to-file"></i>{t('conflict.openFile')}
              </button>
              <button type="button" class="banner-btn conflict-mark-resolved" onclick={() => vscode.postMessage({ type: 'stageFile', payload: { file: file.path } })} use:tooltip={t('conflict.markResolved.hint')}>
                <i class="codicon codicon-check"></i>{t('conflict.markResolved')}
              </button>
            {:else}
              <span class="conflict-file-done" in:arrivalFade><i class="codicon codicon-check"></i>{t('conflict.resolved')}</span>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>
  {#if !allResolved}
    <div class="conflict-progress motion-moves" style:transform="scaleX({resolved / total})"></div>
  {/if}
</StatusBar>

<style>
  .conflict-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    max-width: 100%;
    padding: 0.2rem 0.4rem;
    border: none;
    border-radius: var(--radius-small);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    cursor: pointer;
    transition: color var(--motion-hover);
  }

  .conflict-toggle:hover { color: var(--text-primary); }

  /* Within the detail's box, which cuts what is outside it. */
  .conflict-toggle:focus-visible { outline-offset: -1px; }

  .conflict-files {
    max-height: 22rem;
    padding: 0 1.2rem 0.6rem;
    overflow-y: auto;
  }

  .conflict-file-row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 2.8rem;
    padding-left: 1.6rem;
    border-radius: var(--radius-control);
    transition: background var(--motion-hover);
  }

  .conflict-file-row:hover { background: var(--fill-soft); }

  .conflict-file {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 0.8rem;
    min-width: 0;
    padding: 0.4rem 0.8rem;
    border: none;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .resolved .conflict-file { color: var(--text-secondary); }

  .conflict-file-done {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.4rem;
    padding-right: 1rem;
    font-size: var(--text-sm);
    color: var(--status-success);
  }

  .conflict-file-dir { color: var(--text-secondary); }

  .conflict-file-row .banner-btn { flex-shrink: 0; }

  /* Over the line at the bottom of the bar. */
  .conflict-progress {
    position: absolute;
    inset: auto 0 -1px;
    height: 0.2rem;
    background: var(--status-success);
    transform-origin: left;
    transition: transform var(--motion-fold);
  }
</style>
