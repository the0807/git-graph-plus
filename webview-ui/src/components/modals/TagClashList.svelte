<script lang="ts">
  import type { SvelteMap } from 'svelte/reactivity';
  import type { TagClash, TagCommit } from '../../../../src/git/types';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { remoteAddress } from '../../lib/remote-address';
  import { t } from '../../lib/i18n/index.svelte';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { tagChoices, tagCommitDate } from '../../lib/tag-clash';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';

  // The tags that a fetch would leave alone, to pick those that become the
  // remote's.

  interface Props {
    clashes: TagClash[];
    /** The remote whose tag each picked one becomes, by tag name. */
    picked: SvelteMap<string, string>;
  }
  let { clashes, picked }: Props = $props();

  const choices = $derived(tagChoices(clashes));
  const allPicked = $derived(clashes.every(({ name }) => picked.has(name)));

  function pick(name: string, remote: string, on: boolean): void {
    if (on) picked.set(name, remote);
    else picked.delete(name);
  }
  function pickAll(on: boolean): void {
    if (!on) picked.clear();
    else for (const { name, remotes } of clashes) if (!picked.has(name)) picked.set(name, remotes[0].remote);
  }

  const about = (commit: TagCommit) => `${commit.subject}\n${shortHash(commit.hash)} · ${commit.author} · ${dateFormatStore.long(tagCommitDate(commit))}`;
</script>

{#snippet side(where: string, address: string, commit: TagCommit | null, newer: boolean, used: boolean)}
  <span class="tag-clash-where" class:is-used={used} use:tooltip={address}>{where}</span>
  {#if commit}
    <span class="tag-clash-subject" class:is-used={used} use:tooltip={about(commit)}>{commit.subject}</span>
    <span class="tag-clash-date">
      {#if newer}<span class="tag-clash-newer">{t('tagClash.newer')}</span>{/if}
      {dateFormatStore.relative(tagCommitDate(commit))}
    </span>
  {:else}
    <span class="tag-clash-subject tag-clash-rest">{t('tagClash.unknown')}</span>
  {/if}
{/snippet}

<div class="tag-clash-list motion-content">
  <label class="modal-checkbox tag-clash-header">
    <input type="checkbox" checked={allPicked} indeterminate={!allPicked && picked.size > 0} onchange={e => pickAll(e.currentTarget.checked)} />
    <span>{t('tagClash.pick')}</span>
  </label>
  <ul>
    {#each choices as { name, remote, local, theirs, newer, sameCommit } (`${name}\0${remote}`)}
      {@const on = picked.get(name) === remote}
      <li>
        <label class="modal-checkbox tag-clash-row">
          <input type="checkbox" checked={on} onchange={e => pick(name, remote, e.currentTarget.checked)} />
          <span class="tag-clash-tag">
            <span use:tooltip={ifCut(name)} class="modal-pill modal-pill--tag"><i class="codicon codicon-tag"></i><span class="modal-pill-text">{name}</span></span>
            <span class="tag-clash-sides">
              {#if sameCommit}
                <span class="tag-clash-where" use:tooltip={remoteAddress(remote)}>{remote}</span>
                <span class="tag-clash-subject tag-clash-rest">{t('tagClash.sameCommit')}</span>
              {:else}
                {@render side(t('tagClash.local'), '', local, newer === 'local', !on)}
                {@render side(remote, remoteAddress(remote), theirs, newer === 'remote', on)}
              {/if}
            </span>
          </span>
        </label>
      </li>
    {/each}
  </ul>
</div>

<style>
  .tag-clash-list {
    margin-bottom: 1.2rem;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
    max-height: min(40vh, 34rem);
    overflow-x: hidden;
    overflow-y: auto;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0.4rem 0;
  }
  .tag-clash-header {
    position: sticky;
    top: 0;
    z-index: 1;
    gap: 0.8rem;
    padding: 0.7rem 1.2rem;
    /* The tint lies over the modal's own color, as rows scroll beneath. */
    background: linear-gradient(var(--fill), var(--fill)), var(--vscode-editorWidget-background, var(--bg-secondary));
    border-bottom: 1px solid var(--border-color);
  }
  /* The whole row is the checkbox's label, so a click anywhere picks it. */
  .tag-clash-row {
    align-items: flex-start;
    gap: 0.8rem;
    padding: 0.6rem 1.2rem;
    line-height: 1.8rem;
    transition: background var(--motion-hover);
  }
  .tag-clash-row:hover { background: var(--bg-hover); }
  /* On the line of the tag's name. */
  .tag-clash-row input { margin: 0.2rem 0; }
  .tag-clash-tag {
    flex: 1;
    min-width: 0;
  }
  /* Alone on its line, so it needn't leave room for another one. */
  .tag-clash-tag > .modal-pill { max-width: 100%; }
  .tag-clash-where, .tag-clash-subject {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tag-clash-sides {
    display: grid;
    grid-template-columns: fit-content(9rem) minmax(0, 1fr) auto;
    column-gap: 1rem;
    margin-top: 0.4rem;
    font-size: var(--text-sm);
  }
  /* What the tag is on after the fetch stands out from the other side. */
  .tag-clash-where, .tag-clash-subject { opacity: 0.7; }
  .is-used { opacity: 1; }
  .tag-clash-rest { grid-column: 2 / -1; }
  .tag-clash-date {
    text-align: right;
    white-space: nowrap;
  }
  .tag-clash-newer {
    margin-right: 0.4rem;
    padding: 0 0.6rem;
    border-radius: var(--radius-pill);
    background: var(--fill-strong);
    font-size: var(--text-xs);
  }
</style>
