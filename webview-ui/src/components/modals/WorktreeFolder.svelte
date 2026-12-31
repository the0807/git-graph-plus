<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';

  // The folder of the worktree a modal is about.

  interface Props {
    displayPath: string;
    /** With these, the folder has buttons for them. */
    onCopyPath?: () => void;
    onReveal?: () => void;
  }

  let { displayPath, onCopyPath, onReveal }: Props = $props();

  // The folder's own name stands out from where it is.
  const nameAt = $derived(Math.max(displayPath.lastIndexOf('/'), displayPath.lastIndexOf('\\')) + 1);
</script>

<div class="worktree-folder">
  <i class="codicon codicon-folder"></i>
  <div class="folder-text">
    <div class="folder-name truncate" use:tooltip={ifCut(displayPath.slice(nameAt))}>{displayPath.slice(nameAt) || displayPath}</div>
    <div class="folder-path truncate" use:tooltip={ifCut(displayPath)}>{displayPath}</div>
  </div>
  {#if onCopyPath}
    <button class="icon-btn" aria-label={t('file.copyPath')} use:tooltip={t('file.copyPath')} onclick={onCopyPath}><i class="codicon codicon-copy"></i></button>
  {/if}
  {#if onReveal}
    <button class="icon-btn" aria-label={t('file.revealInExplorer')} use:tooltip={t('file.revealInExplorer')} onclick={onReveal}><i class="codicon codicon-folder-opened"></i></button>
  {/if}
</div>

<style>
  .worktree-folder {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin-bottom: 1.4rem;
    padding: 0.8rem 0.8rem 0.8rem 1.2rem;
    border-radius: var(--radius-box);
    background: var(--fill-soft);
  }

  .worktree-folder > .codicon { color: var(--text-secondary); }

  .folder-text {
    flex: 1;
    min-width: 0;
    margin: 0 0.6rem;
    user-select: text;
  }

  .folder-name { font-weight: 600; }

  .folder-path {
    margin-top: 0.2rem;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
</style>
