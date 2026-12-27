<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { leaveCopy } from '../../lib/leave-copy';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';

  // Asks for the good commit once the bad end of a bisect is picked.

  interface Props {
    bad: string;
    onCancel: () => void;
  }

  let { bad, onCancel }: Props = $props();
</script>

<div class="bisect-indicator motion-popup motion-up" out:leaveCopy>
  <i class="codicon codicon-search"></i>
  <span class="bisect-indicator-label">{t('bisect.clickGoodPrompt')}</span>
  <span class="bisect-indicator-hash">{shortHash(bad)}</span>
  <button class="bisect-indicator-cancel icon-btn" aria-label={t('bisect.cancelSelect')} use:tooltip={t('bisect.cancelSelect')} onclick={onCancel}>
    <i class="codicon codicon-close"></i>
  </button>
</div>

<style>
  /* ---- Bisect indicator ---- */
  .bisect-indicator {
    position: fixed;
    bottom: 1.2rem;
    left: 50%;
    transform: translateX(-50%);
    /* From the middle, only half the window would be its room. */
    width: max-content;
    max-width: calc(100% - 2.4rem);
    box-sizing: border-box;
    background: color-mix(in srgb, var(--status-danger) 15%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-danger) 40%, transparent);
    color: var(--status-danger);
    padding: 0.6rem 1.4rem;
    border-radius: var(--radius-pill);
    font-size: var(--text-base);
    display: flex;
    align-items: center;
    gap: 0.8rem;
    z-index: 100;
    box-shadow: var(--shadow-popup);
    backdrop-filter: blur(8px);
  }

  .bisect-indicator-label {
    color: var(--text-secondary);
    font-size: 0.9em;
  }

  .bisect-indicator-hash {
    font-family: var(--vscode-editor-font-family, monospace);
    color: var(--status-danger);
  }

  /* ---- Light theme overrides ---- */
  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .bisect-indicator {
    background: color-mix(in srgb, var(--status-danger) 8%, transparent);
    border-color: color-mix(in srgb, var(--status-danger) 30%, transparent);
  }
</style>
