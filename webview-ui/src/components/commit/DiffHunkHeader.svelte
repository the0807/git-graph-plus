<script lang="ts">
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';

  // The bar above a hunk: its line range and what can be reversed.

  interface Props {
    label: string;
    /** Set when the whole hunk can be reversed. */
    onReverseHunk?: () => void;
    /** How many selected lines can be reversed. */
    selectedCount?: number;
    onReverseLines?: () => void;
  }

  let { label, onReverseHunk, selectedCount = 0, onReverseLines }: Props = $props();

  /** Where there is no room for the button's text. */
  const ifIconOnly = (text: string) => (button: HTMLElement): string | undefined =>
    button.querySelector<HTMLElement>('.button-text')?.offsetWidth ? undefined : text;
</script>

<div class="diff-hunk-header">
  <div class="hunk-header-inner">
    <span class="diff-hunk-range" use:tooltip={ifCut(label)}>{label}</span>
    {#if onReverseHunk}
      <button class="hunk-action-btn hunk-hunk-btn" onclick={onReverseHunk}
              aria-label={t('file.reverseHunk')} use:tooltip={ifIconOnly(t('file.reverseHunk'))}>
        <i class="codicon codicon-discard"></i>
        <span class="button-text">{t('file.reverseHunk')}</span>
      </button>
    {/if}
    <!-- Last, so that it doesn't push the other button away as it appears. -->
    {#if selectedCount > 0}
      <button class="hunk-action-btn hunk-lines-btn" onclick={onReverseLines}
              aria-label={t('file.reverseLines')} use:tooltip={ifIconOnly(t('file.reverseLines'))}>
        <i class="codicon codicon-discard"></i>
        <span><span class="button-text">{t('file.reverseLines')}</span> ({selectedCount})</span>
      </button>
    {/if}
  </div>
</div>

<style>
  /* As high as its block counts on (DiffRows). */
  .diff-hunk-header {
    box-sizing: border-box;
    height: var(--diff-header-height);
    display: flex;
    align-items: center;
    padding: 0.2rem 0.8rem;
    background: linear-gradient(var(--fill-soft), var(--fill-soft)), var(--bg-primary);
    color: var(--text-secondary);
    /* Smaller than the code, but readable with a small editor font too. */
    font-size: max(1.2rem, 0.85em);
    border-bottom: 1px solid var(--border-color);
  }

  /* inline-flex (content width, not the hunk's full max-content width) so the
     label + buttons cluster at the left and the buttons sit right after the
     label instead of being pushed to the far-right edge. Sticky keeps
     them pinned to the viewport's left so they stay reachable when the diff is
     scrolled horizontally. */
  .hunk-header-inner {
    display: inline-flex;
    align-items: center;
    gap: 0.8rem;
    position: sticky;
    left: 0.8rem;
    /* No wider than what is in view (.diff-panel is the container), less the
       bar's padding: the label gives way, and the buttons stay in view. */
    max-width: calc(100cqw - 1.6rem);
  }

  /* In a narrow panel their tooltips still say what they do. */
  @container (max-width: 44rem) {
    .button-text { display: none; }
  }

  /* No flex-grow: the label takes only its own width so it can't push the
     buttons right. It may still shrink/ellipsize if the panel is very narrow. */
  .diff-hunk-range {
    font-family: var(--vscode-editor-font-family, monospace);
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .hunk-action-btn {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-shrink: 0;
    white-space: nowrap;
    padding: 1px 0.6rem;
    background: transparent;
    border: none;
    cursor: pointer;
    font-size: inherit;
    color: var(--status-danger);
    transition: opacity var(--motion-hover), background var(--motion-hover);
  }

  /* The Reverse HUNK button is a hover/focus affordance; the Reverse LINES button
     is explicit (only renders when a selection exists), so it's always visible. */
  .hunk-hunk-btn {
    opacity: 0;
    transition: opacity var(--motion-hover);
  }

  .hunk-action-btn:hover {
    background: color-mix(in srgb, var(--vscode-inputValidation-errorBackground, #f44336) 25%, transparent);
  }

  .hunk-action-btn i {
    font-size: 1em;
  }

  :global(.diff-hunk.reversible:hover) .hunk-hunk-btn,
  :global(.sbs-header.hunk-hover) .hunk-hunk-btn,
  :global(.diff-hunk.has-selection) .hunk-hunk-btn,
  :global(.sbs-header.has-selection) .hunk-hunk-btn,
  .hunk-action-btn:focus {
    opacity: 1;
  }
</style>
