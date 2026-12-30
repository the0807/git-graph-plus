<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import { fmtCount } from '../../lib/utils/format-count';
  import { lineCountsText } from '../../lib/utils/line-counts';

  /** The lines a change adds and deletes, such as `+12 -3`; a zero is left out.
   *  A hyphen, as git writes it: the minus sign sits too low in some fonts. */
  interface Props {
    added: number;
    deleted: number;
    /** Without a tooltip of its own, where what holds it has one. */
    plain?: boolean;
  }

  let { added, deleted, plain = false }: Props = $props();
  const spoken = $derived(lineCountsText({ added, deleted }));
</script>

{#if added > 0 || deleted > 0}
  <span class="line-counts" role="img" aria-label={spoken} use:tooltip={plain ? undefined : spoken}>
    {#if added > 0}<span class="added">+{fmtCount(added)}</span>{/if}
    {#if deleted > 0}<span class="deleted">-{fmtCount(deleted)}</span>{/if}
  </span>
{/if}

<style>
  .line-counts {
    display: inline-flex;
    flex-shrink: 0;
    gap: 0.5rem;
    font-size: var(--text-xs);
    font-weight: normal;
    font-variant-numeric: tabular-nums;
  }

  .added { color: var(--vscode-gitDecoration-addedResourceForeground, #4caf50); }
  .deleted { color: var(--vscode-gitDecoration-deletedResourceForeground, #f44336); }
</style>
