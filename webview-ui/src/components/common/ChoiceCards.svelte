<script module lang="ts">
  // A pick-one choice shown as side-by-side cards, each with a line saying
  // what it means (unless the modal says it below). A radio group: arrow keys
  // move between the enabled cards.
  export interface ChoiceCard<T extends string> {
    value: T;
    /** A codicon class, or the URL of an image for a logo codicons lack. */
    icon: string | { src: string };
    title: string;
    /** A git flag the choice maps to, shown as a badge (`--local`, `-b`). */
    flag?: string;
    detail?: string;
    /** Grey the detail, as for a scope that holds nothing. */
    detailMuted?: boolean;
    disabled?: boolean;
  }
</script>

<script lang="ts" generics="V extends string">
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { slideMark } from '../../lib/actions/slide-mark';

  interface Props {
    options: ChoiceCard<V>[];
    value: V;
    onChange: (value: V) => void;
    /** The id of a visible element naming the group, or else `ariaLabel`. */
    labelledby?: string;
    ariaLabel?: string;
  }

  let { options, value, onChange, labelledby, ariaLabel }: Props = $props();

  // The group's one tab stop: the picked card, or the first that can be when
  // none is (or it is disabled), so Tab always reaches the group.
  const tabStop = $derived((options.find(o => o.value === value && !o.disabled) ?? options.find(o => !o.disabled))?.value);

  function onKeydown(e: KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const enabled = options.filter(o => !o.disabled);
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
    const at = enabled.findIndex(o => o.value === value);
    const next = enabled[(at + step + enabled.length) % enabled.length];
    if (!next || next.value === value) return;
    onChange(next.value);
    (e.currentTarget as HTMLElement).querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)?.focus();
  }
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="choice-cards" use:slideMark={value} role="radiogroup" aria-labelledby={labelledby} aria-label={labelledby ? undefined : ariaLabel} onkeydown={onKeydown}>
  {#each options as o (o.value)}
    <button
      type="button"
      class="choice-card"
      class:selected={value === o.value}
      role="radio"
      aria-checked={value === o.value}
      tabindex={tabStop === o.value ? 0 : -1}
      disabled={o.disabled}
      data-value={o.value}
      onclick={() => onChange(o.value)}
      use:tooltip={ifCut([o.title, o.detail].filter(Boolean).join('\n'))}
    >
      <span class="choice-head">
        {#if typeof o.icon === 'string'}
          <i class="codicon {o.icon}"></i>
        {:else}
          <img class="choice-logo" src={o.icon.src} alt="" />
        {/if}
        <span class="choice-title">{o.title}</span>
        {#if o.flag}<span class="modal-flag-badge choice-flag">{o.flag}</span>{/if}
      </span>
      {#if o.detail}<span class="choice-detail" class:muted={o.detailMuted}>{o.detail}</span>{/if}
    </button>
  {/each}
</div>

<style>
  .choice-cards {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 0.8rem;
  }

  .choice-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.4rem;
    min-width: 0;
    padding: 0.8rem 1rem;
    text-align: left;
    font-size: inherit;
    font-weight: normal;
    color: var(--text-primary);
    background: transparent;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
    cursor: pointer;
    position: relative;
    z-index: 1;
  }

  .choice-card:hover:not(.selected):not(:disabled) {
    background: var(--bg-hover);
  }

  .choice-card.selected {
    border-color: transparent;
    z-index: 0;
  }

  /* Over the border: it slides over from the other card (slideMark). */
  .choice-card.selected::before {
    content: '';
    position: absolute;
    z-index: -1;
    top: -1px;
    bottom: -1px;
    left: -1px;
    width: calc(100% + 2px);
    box-sizing: border-box;
    border: 1px solid var(--vscode-focusBorder, #007fd4);
    border-radius: inherit;
    background: color-mix(in srgb, var(--vscode-focusBorder, #007fd4) 10%, transparent);
  }

  .choice-card:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .choice-head {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .choice-head .codicon {
    font-size: 1.4rem;
    flex-shrink: 0;
  }

  .choice-logo {
    width: 1.4rem;
    height: 1.4rem;
    flex-shrink: 0;
  }

  .choice-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .choice-flag {
    flex-shrink: 0;
  }

  .choice-detail {
    padding-left: 2rem;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .choice-detail.muted {
    font-style: italic;
    opacity: 0.8;
  }
</style>
