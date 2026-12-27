<script lang="ts">
  import { samePath } from '../../../../src/utils/path';
  import { repoEntry } from '../../../../src/utils/repo-list';
  import { dismissOutside } from '../../lib/actions/dismiss-outside';
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { leaveCopy } from '../../lib/leave-copy';
  import { menuItemForKey } from '../../lib/menu-keys';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { Dropdown } from '../../lib/utils/dropdown.svelte';
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import { getVsCodeApi } from '../../lib/vscode-api';

  // The repository shown, and the list to switch to another one.

  const dropdown = new Dropdown();

  // The repo list can lag behind the active repo — e.g. VS Code's SCM switches
  // focus to a repo the extension's discovery did not surface. Resolve the
  // active path directly in that case: falling back to `repos[0]` would keep
  // showing the previously active (main) repo while the graph already switched.
  // See issue #96.
  const activeRepoInfo = $derived(uiStore.activeRepo ? repoEntry(uiStore.repos, uiStore.activeRepo) : uiStore.repos[0]);

  // Workspaces with many repos (issue #121) get a type-to-filter input at the
  // top of the dropdown; short lists stay a plain menu.
  const REPO_FILTER_THRESHOLD = 8;
  let repoQuery = $state('');
  let repoHighlight = $state(0);
  let repoListEl = $state<HTMLDivElement | undefined>();
  const showRepoFilter = $derived(uiStore.repos.length > REPO_FILTER_THRESHOLD);
  const filteredRepos = $derived.by(() => {
    const q = repoQuery.trim().toLowerCase();
    return q ? uiStore.repos.filter(r => r.name.toLowerCase().includes(q)) : uiStore.repos;
  });

  function toggleRepoDropdown() {
    if (uiStore.repos.length <= 1) return;
    dropdown.toggle();
    repoQuery = '';
    repoHighlight = 0;
  }

  function pickRepo(repoPath: string) {
    dropdown.close();
    getVsCodeApi().postMessage({ type: 'switchRepo', payload: { path: repoPath } });
  }

  function onRepoFilterInput() {
    repoHighlight = 0;
  }

  function onRepoFilterKeydown(e: KeyboardEvent) {
    const n = filteredRepos.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n === 0) return;
      repoHighlight = (repoHighlight + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      const el = repoListEl?.querySelectorAll<HTMLElement>('.repo-dropdown-item')[repoHighlight];
      el?.scrollIntoView?.({ block: 'nearest' });
    } else if (isSubmitEnter(e)) {
      e.preventDefault();
      const repo = filteredRepos[repoHighlight];
      if (repo) pickRepo(repo.path);
    }
  }

  // A short list has no filter, whose field would take the arrows. Stopped here
  // so that the graph's own don't also fire.
  function onMenuKeydown(e: KeyboardEvent) {
    if (!dropdown.open || showRepoFilter) return;
    const items = [...(repoListEl?.querySelectorAll<HTMLElement>('.repo-dropdown-item') ?? [])];
    const next = menuItemForKey(e.key, items, document.activeElement as HTMLElement | null);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    next.focus();
  }

  function focusOnMount(node: HTMLInputElement) {
    node.focus();
  }
</script>

<svelte:window onkeydown={dropdown.onkeydown} />

<!-- Not before the first list: another text in its place would then change its width. -->
{#if activeRepoInfo}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="repo-pill-wrapper motion-content" onkeydown={onMenuKeydown} use:dismissOutside={dropdown.open ? dropdown.close : null}>
    <!-- With no other one to switch to, it is only a name. -->
    <svelte:element
      this={uiStore.repos.length > 1 ? 'button' : 'span'}
      class="repo-pill"
      class:clickable={uiStore.repos.length > 1}
      aria-haspopup={uiStore.repos.length > 1 ? 'true' : undefined}
      aria-expanded={uiStore.repos.length > 1 ? dropdown.open : undefined}
      onclick={toggleRepoDropdown}
      use:tooltip={ifCut(activeRepoInfo.name)}
      use:fadeOnChange={activeRepoInfo.path}
    >
      <i class="codicon {
        activeRepoInfo.type === 'submodule' ? 'codicon-archive' : 
        activeRepoInfo.type === 'nested' ? 'codicon-folder-library' : 
        'codicon-repo'
      } repo-icon"></i>
      <span class="repo-name">
        {activeRepoInfo.name}
      </span>
      {#if uiStore.repos.length > 1}
        <i class="codicon codicon-chevron-down repo-chevron motion-turn"></i>
      {/if}
    </svelte:element>
    {#if dropdown.open}
      <div class="repo-dropdown menu-surface motion-popup" out:leaveCopy>
        {#if showRepoFilter}
          <div class="repo-filter-wrap">
            <input
              class="menu-search-input"
              type="text"
              bind:value={repoQuery}
              oninput={onRepoFilterInput}
              onkeydown={onRepoFilterKeydown}
              placeholder={t('toolbar.filterRepos')}
              autocomplete="off"
              spellcheck="false"
              use:focusOnMount
            />
          </div>
        {/if}
        <div class="repo-dropdown-list" bind:this={repoListEl}>
          {#each filteredRepos as repo, i (repo.path)}
            <button
              class="repo-dropdown-item menu-row"
              class:active={samePath(repo.path, uiStore.activeRepo)}
              class:highlighted={showRepoFilter && i === repoHighlight}
              onclick={() => pickRepo(repo.path)}
              use:tooltip={repo.path}
              onmouseenter={() => { repoHighlight = i; }}
            >
              <i class="codicon {
                samePath(repo.path, uiStore.activeRepo) ? 'codicon-check' :
                repo.type === 'submodule' ? 'codicon-archive' : 
                repo.type === 'nested' ? 'codicon-folder-library' :
                'codicon-repo'
              }"></i>
              <span class="repo-dropdown-item-name">{repo.name}</span>
            </button>
          {:else}
            <div class="repo-dropdown-empty">{t('toolbar.noMatchingRepos')}</div>
          {/each}
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .repo-pill-wrapper {
    position: relative;
    min-width: 0;
  }

  .repo-pill {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    height: var(--control-height);
    max-width: min(20rem, 100%);
    padding: 0 0.7rem;
    background: transparent;
    color: var(--text-primary);
    border-radius: var(--radius-control);
    cursor: default;
  }

  .repo-pill.clickable {
    cursor: pointer;
  }

  .repo-pill.clickable:hover {
    background: var(--fill);
  }

  .repo-icon {
    opacity: 0.7;
  }

  .repo-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .repo-chevron {
    font-size: 1.2rem;
    opacity: 0.6;
    margin-left: -0.2rem;
    /* The glyph is box-centred, but next to lowercase text the eye centres on
       the x-height, which sits lower, so the chevron reads as floating high.
       Nudge it down to line up with the name. */
    transform: translateY(1px);
  }

  .repo-dropdown {
    position: absolute;
    top: calc(100% + 0.4rem);
    left: 0;
    min-width: 18rem;
    max-width: calc(100vw - 3.2rem);
    z-index: 100;
    /* Cap the height so long repo lists scroll instead of running off the
       webview (issue #121); only the list scrolls, the filter stays pinned. */
    display: flex;
    flex-direction: column;
    max-height: min(40rem, calc(100vh - 6rem));
  }

  .repo-dropdown-list {
    overflow-y: auto;
    min-height: 0;
  }

  .repo-filter-wrap {
    padding: 0.2rem 0.2rem 0.6rem;
    margin-bottom: 0.4rem;
    border-bottom: 1px solid var(--border-color);
    flex-shrink: 0;
  }

  .repo-dropdown-empty {
    padding: 0.5rem 1rem;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .repo-dropdown-item-name {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @container page (max-width: 42rem) {
    .repo-pill { padding: 0 0.6rem; }
  }

  @container page (max-width: 34rem) {
    .repo-chevron { display: none; }
  }
</style>
