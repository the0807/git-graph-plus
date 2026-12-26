<script lang="ts">
  import { onMount } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import type { BranchCleanup, CleanupBranch } from '../../../../src/git/types';
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { requestFromHost } from '../../lib/utils/host-request';
  import Modal from '../common/Modal.svelte';
  import ModalWarning from '../common/ModalWarning.svelte';

  /** Counting the commits of many branches in a large repository takes a while. */
  const CLEANUP_TIMEOUT_MS = 120_000;

  interface Props {
    onClose: () => void;
    onDelete: (branches: CleanupBranch[]) => void;
  }
  let { onClose, onDelete }: Props = $props();

  type Row = CleanupBranch & { unmerged?: number };

  let found = $state.raw<BranchCleanup | 'failed' | null>(null);
  /** The names picked. Only merged branches are to begin with. */
  const picked = new SvelteSet<string>();

  const groups = $derived.by((): Array<{ label: string; rows: Row[] }> => {
    if (found === null || found === 'failed') return [];
    return [
      { label: t('cleanUp.merged', { base: found.base ?? '' }), rows: found.merged },
      { label: t('cleanUp.gone'), rows: found.gone },
    ].filter(group => group.rows.length > 0);
  });
  const chosen = $derived(groups.flatMap(group => group.rows).filter(row => picked.has(row.name)));
  const losesCommits = $derived(chosen.some(row => (row.unmerged ?? 0) > 0));

  onMount(() => {
    const req = requestFromHost('branchCleanupData', requestId => ({ type: 'getBranchCleanup', payload: { requestId } }), CLEANUP_TIMEOUT_MS);
    req.promise.then(({ cleanup }) => {
      found = cleanup ?? 'failed';
      for (const { name } of cleanup?.merged ?? []) picked.add(name);
    }, () => { found = 'failed'; });
    return req.cancel;
  });

  const allPicked = (rows: Row[]) => rows.every(row => picked.has(row.name));

  function pick(rows: Row[], on: boolean): void {
    for (const { name } of rows) {
      if (on) picked.add(name);
      else picked.delete(name);
    }
  }

  const unmergedText = (count: number) => (count === 1 ? t('cleanUp.unmergedOne') : t('cleanUp.unmerged', { count: String(count) }));
</script>

<Modal title={t('cleanUp.title')} {onClose} wide>
  <p class="modal-desc">{t('cleanUp.desc')}</p>
  {#if found === null}
    <p class="modal-desc clean-up-loading"><span class="spinner"></span>{t('cleanUp.loading')}</p>
  {:else if found === 'failed'}
    <p class="modal-desc">{t('cleanUp.unavailable')}</p>
  {:else if groups.length === 0}
    <p class="modal-desc">{t('cleanUp.none')}</p>
  {/if}
  {#each groups as { label, rows } (label)}
    <label class="modal-checkbox modal-checkbox--danger clean-up-group">
      <input type="checkbox" checked={allPicked(rows)} indeterminate={!allPicked(rows) && rows.some(row => picked.has(row.name))} onchange={e => pick(rows, e.currentTarget.checked)} />
      <span>{label} ({rows.length})</span>
    </label>
    <ul class="modal-list">
      {#each rows as row (row.name)}
        <li class="modal-list-row">
          <label class="modal-checkbox modal-checkbox--danger clean-up-row">
            <input type="checkbox" checked={picked.has(row.name)} onchange={e => pick([row], e.currentTarget.checked)} />
            <span class="clean-up-name" use:tooltip={row.name}>{row.name}</span>
            {#if row.unmerged}<span class="clean-up-unmerged">{unmergedText(row.unmerged)}</span>{/if}
          </label>
        </li>
      {/each}
    </ul>
  {/each}
  {#if losesCommits}
    <ModalWarning text={t('cleanUp.unmergedWarning')} />
  {/if}
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="danger-btn" disabled={chosen.length === 0} onclick={() => onDelete(chosen.map(({ name, hash }) => ({ name, hash })))}>
      {t('cleanUp.delete', { count: String(chosen.length) })}
    </button>
  </div>
</Modal>

<style>
  .clean-up-loading {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  /* Lines its box up with those of the rows below. */
  .clean-up-group {
    margin: 0 0 4px;
    padding-left: 11px;
  }
  .clean-up-row {
    flex: 1;
    min-width: 0;
  }
  .clean-up-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-primary);
  }
  .clean-up-unmerged {
    margin-left: auto;
    flex-shrink: 0;
    color: var(--status-warning);
    font-size: 11px;
  }
</style>
