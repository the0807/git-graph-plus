<script lang="ts">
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

<div class="bisect-indicator motion-popup" out:leaveCopy>
  <i class="codicon codicon-search"></i>
  <span class="bisect-indicator-label">{t('bisect.clickGoodPrompt')}</span>
  <span class="bisect-indicator-hash">{shortHash(bad)}</span>
  <button class="bisect-indicator-cancel" aria-label={t('bisect.cancelSelect')} onclick={onCancel}>
    <i class="codicon codicon-close"></i>
  </button>
</div>

<style>
  /* ---- Bisect indicator ---- */
  .bisect-indicator {
    position: fixed;
    bottom: 12px;
    left: 50%;
    transform: translateX(-50%);
    background: color-mix(in srgb, var(--status-danger) 15%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-danger) 40%, transparent);
    color: var(--status-danger);
    padding: 6px 14px;
    border-radius: 20px;
    font-size: var(--vscode-font-size, 13px);
    display: flex;
    align-items: center;
    gap: 8px;
    z-index: 100;
    box-shadow: 0 4px 16px rgba(0,0,0,0.3);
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

  .bisect-indicator-cancel {
    background: transparent;
    color: var(--text-secondary);
    border: none;
    padding: 2px;
    border-radius: 4px;
    cursor: pointer;
    display: flex;
    align-items: center;
    font-size: inherit;
  }

  .bisect-indicator-cancel:hover {
    background: rgba(255, 255, 255, 0.1);
    color: var(--text-primary);
  }

  /* ---- Light theme overrides ---- */
  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .bisect-indicator {
    background: color-mix(in srgb, var(--status-danger) 8%, transparent);
    border-color: color-mix(in srgb, var(--status-danger) 30%, transparent);
    color: var(--status-danger);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.1);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .bisect-indicator-cancel:hover {
    background: rgba(0, 0, 0, 0.06);
  }
</style>
