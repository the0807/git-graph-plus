<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';

  let { checked, onChange }: { checked: boolean; onChange: (on: boolean) => void } = $props();
</script>

<label class="autosquash-row motion-content">
  <span class="autosquash-switch">
    <input
      type="checkbox"
      role="switch"
      {checked}
      oninput={(e) => onChange(e.currentTarget.checked)}
    />
    <span class="autosquash-slider motion-moves"></span>
  </span>
  <span class="autosquash-text">
    <span class="autosquash-label">{t('rebase.autosquash')}</span>
    <span class="autosquash-desc">{t('rebase.autosquashHint')}</span>
  </span>
</label>

<style>
  .autosquash-row {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.8rem 1rem;
    margin-bottom: 1rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
    cursor: pointer;
    user-select: none;
  }

  .autosquash-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .autosquash-label {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-primary);
  }

  .autosquash-desc {
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }

  /* Sliding on/off switch: hidden checkbox + a slider span (pseudo-elements
     don't render on <input>, so the thumb lives on the span). */
  .autosquash-switch {
    position: relative;
    display: inline-block;
    flex-shrink: 0;
    width: 3rem;
    height: 1.6rem;
  }

  .autosquash-switch input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
    z-index: 1;
  }

  .autosquash-slider {
    position: absolute;
    inset: 0;
    border-radius: var(--radius-pill);
    background: var(--border-color);
    transition: background var(--motion-fold);
    pointer-events: none;
  }

  .autosquash-slider::after {
    content: '';
    position: absolute;
    top: 0.2rem;
    left: 0.2rem;
    width: 1.2rem;
    height: 1.2rem;
    border-radius: 50%;
    background: #fff;
    transition: transform var(--motion-fold);
  }

  .autosquash-switch input:checked + .autosquash-slider {
    background: var(--vscode-button-background, #0e639c);
  }

  .autosquash-switch input:checked + .autosquash-slider::after {
    background: var(--vscode-button-foreground, #fff);
    transform: translateX(1.4rem);
  }

  .autosquash-switch input:focus-visible + .autosquash-slider {
    outline: 1px solid var(--vscode-focusBorder, #007fd4);
    outline-offset: 1px;
  }
</style>
