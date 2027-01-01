<script lang="ts">
  import { onMount } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import type { BranchCleanup, CleanupBranch, CleanupCandidate } from '../../../../src/git/types';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { requestFromHost } from '../../lib/utils/host-request';
  import CommitMeta from '../common/CommitMeta.svelte';
  import Modal from '../common/Modal.svelte';
  import ModalWarning from '../common/ModalWarning.svelte';

  /** Counting the commits of many branches in a large repository takes a while. */
  const CLEANUP_TIMEOUT_MS = 120_000;

  interface Props {
    onClose: () => void;
    onDelete: (branches: CleanupBranch[]) => void;
  }
  let { onClose, onDelete }: Props = $props();

  type Row = CleanupCandidate & { unmerged?: number };
  interface Group { kind: 'merged' | 'gone'; label: string; rows: Row[] }

  let found = $state.raw<BranchCleanup | 'failed' | null>(null);
  /** The names picked. To begin with, the merged branches, except those that
   *  may just have been created. */
  const picked = new SvelteSet<string>();

  const groups = $derived.by((): Group[] => {
    if (found === null || found === 'failed') return [];
    const all: Group[] = [
      { kind: 'merged', label: t('cleanUp.merged', { base: found.base ?? '' }), rows: found.merged },
      { kind: 'gone', label: t('cleanUp.gone'), rows: found.gone },
    ];
    return all.filter(group => group.rows.length > 0);
  });
  const total = $derived(groups.reduce((sum, group) => sum + group.rows.length, 0));
  const chosen = $derived(groups.flatMap(group => group.rows).filter(row => picked.has(row.name)));
  const losesCommits = $derived(chosen.some(row => (row.unmerged ?? 0) > 0));

  onMount(() => {
    const req = requestFromHost('branchCleanupData', requestId => ({ type: 'getBranchCleanup', payload: { requestId } }), CLEANUP_TIMEOUT_MS);
    req.promise.then(({ cleanup }) => {
      found = cleanup ?? 'failed';
      for (const { name, atBase } of cleanup?.merged ?? []) if (!atBase) picked.add(name);
    }, () => { found = 'failed'; });
    return req.cancel;
  });

  const somePicked = (rows: Row[]) => rows.some(row => picked.has(row.name));
  const allPicked = (rows: Row[]) => rows.every(row => picked.has(row.name));

  function pick(rows: Row[], on: boolean): void {
    for (const { name } of rows) {
      if (on) picked.add(name);
      else picked.delete(name);
    }
  }

  const unmergedText = (count: number) => (count === 1 ? t('cleanUp.unmergedOne') : t('cleanUp.unmerged', { count: String(count) }));
</script>

<Modal title={t('cleanUp.title')} {onClose} wide={groups.length > 0}>
  <p class="modal-desc">{t('cleanUp.desc')}</p>
  {#if found === null}
    <p class="clean-up-state motion-wait"><span class="spinner"></span>{t('cleanUp.loading')}</p>
  {:else if found === 'failed'}
    <p class="clean-up-state motion-content"><i class="codicon codicon-warning"></i>{t('cleanUp.unavailable')}</p>
  {:else if groups.length === 0}
    <p class="clean-up-state motion-content"><i class="codicon codicon-check"></i>{t('cleanUp.none')}</p>
  {:else}
    <!-- One box that scrolls as a whole; each group's header stays in view. -->
    <div class="clean-up-list motion-content">
      {#each groups as { kind, label, rows } (kind)}
        <section>
          <label class="modal-checkbox clean-up-header">
            <input type="checkbox" checked={allPicked(rows)} indeterminate={!allPicked(rows) && somePicked(rows)} onchange={e => pick(rows, e.currentTarget.checked)} />
            <span class="clean-up-label" use:tooltip={ifCut(label)}>{label}</span>
            <span class="clean-up-count count-pill">{rows.length}</span>
          </label>
          <ul>
            {#each rows as row (row.name)}
              <li>
                <label class="modal-checkbox clean-up-row">
                  <input type="checkbox" checked={picked.has(row.name)} onchange={e => pick([row], e.currentTarget.checked)} />
                  <span class="clean-up-branch">
                    <span class="clean-up-line">
                      <i class="codicon codicon-git-branch"></i>
                      <span class="clean-up-name" use:tooltip={ifCut(row.name)}>{row.name}</span>
                      {#if row.unmerged}<span class="clean-up-unmerged">{unmergedText(row.unmerged)}</span>{/if}
                    </span>
                    <!-- Its last commit, to tell what the branch was for. -->
                    <span class="clean-up-line clean-up-commit">
                      <span class="clean-up-hash" use:tooltip={row.hash}>{shortHash(row.hash)}</span>
                      <span class="clean-up-subject" use:tooltip={ifCut(row.subject)}>{row.subject}</span>
                      <CommitMeta author={row.author} authorEmail={row.authorEmail} date={dateFormatStore.pick(row.authorDate, row.committerDate)} />
                    </span>
                  </span>
                </label>
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>
  {/if}
  <div class="modal-footer">
    {#if losesCommits}
      <ModalWarning html={tHtml('cleanUp.unmergedWarning')} />
    {/if}
    <div class="form-actions">
      {#if total > 0}
        <!-- Where the other modals tell whether there will be conflicts. -->
        <span class="modal-status" class:is-warning={losesCommits} class:is-success={chosen.length > 0 && !losesCommits} role="status">
          {#if chosen.length === 0}
            {t('cleanUp.nonePicked')}
          {:else}
            <i class="codicon codicon-{losesCommits ? 'warning' : 'check modal-status-check'}"></i>
            <span>{losesCommits ? t('cleanUp.losesCommits') : t('cleanUp.keepsCommits')}</span>
          {/if}
        </span>
        <button onclick={onClose}>{t('common.cancel')}</button>
        <button class="danger-btn" disabled={chosen.length === 0} onclick={() => onDelete(chosen.map(({ name, hash }) => ({ name, hash })))}>{t('sidebar.delete')}{chosen.length > 0 ? ` (${chosen.length})` : ''}</button>
      {:else}
        <button onclick={onClose}>{found === null ? t('common.cancel') : t('common.close')}</button>
      {/if}
    </div>
  </div>
</Modal>

<style>
  .clean-up-state {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    margin: 0;
    padding: 2.4rem 0;
    color: var(--text-secondary);
  }
  .clean-up-list {
    margin-bottom: 1rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
    max-height: min(46vh, 42rem);
    overflow-x: hidden;
    overflow-y: auto;
  }
  .clean-up-list ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .clean-up-list li + li {
    border-top: 1px solid var(--border-color);
  }
  .clean-up-header {
    position: sticky;
    top: 0;
    z-index: 1;
    gap: 0.8rem;
    padding: 0.7rem 1.2rem;
    /* The tint lies over the modal's own color, as rows scroll beneath. */
    background: linear-gradient(var(--fill), var(--fill)), var(--vscode-editorWidget-background, var(--bg-secondary));
    border-bottom: 1px solid var(--border-color);
  }
  section + section .clean-up-header {
    border-top: 1px solid var(--border-color);
  }
  .clean-up-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  /* The whole row is the checkbox's label, so a click anywhere picks it. */
  .clean-up-row {
    align-items: flex-start;
    gap: 0.8rem;
    padding: 0.5rem 1.2rem;
    line-height: 1.8rem;
    transition: background var(--motion-hover);
  }
  /* On the line of the branch's name, whose icon is as large. */
  .clean-up-row input {
    margin: 0.2rem 0;
  }
  .clean-up-row:hover {
    background: var(--bg-hover);
  }
  .clean-up-branch {
    flex: 1;
    min-width: 0;
  }
  .clean-up-line {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }
  .clean-up-commit {
    align-items: baseline;
    /* Under the branch's name: past its icon and gap. */
    padding-left: 2rem;
    font-size: var(--text-xs);
  }
  .clean-up-hash {
    flex-shrink: 0;
    font-family: var(--vscode-editor-font-family, monospace);
  }
  .clean-up-subject {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .clean-up-row .codicon {
    flex-shrink: 0;
    font-size: 1.4rem;
  }
  .clean-up-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .clean-up-unmerged {
    flex-shrink: 0;
    padding: 0 0.6rem;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--status-warning) 15%, transparent);
    color: var(--status-warning);
    font-size: var(--text-xs);
  }
</style>
