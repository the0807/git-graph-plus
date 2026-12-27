<script lang="ts">
  import { samePath } from '../../../../src/utils/path';
  import { repoEntry } from '../../../../src/utils/repo-list';
  import { dismissOutside } from '../../lib/actions/dismiss-outside';
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { leaveCopy } from '../../lib/leave-copy';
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

  function focusOnMount(node: HTMLInputElement) {
    node.focus();
  }
</script>

<svelte:window onkeydown={dropdown.onkeydown} />

<!-- Not before the first list: another text in its place would then change its width. -->
{#if activeRepoInfo}
  <div class="repo-pill-wrapper motion-content" use:dismissOutside={dropdown.open ? dropdown.close : null}>
    <button
      class="repo-pill"
      class:clickable={uiStore.repos.length > 1}
      onclick={toggleRepoDropdown}
      use:tooltip={activeRepoInfo.name}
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
        <i class="codicon codicon-chevron-down repo-chevron"></i>
      {/if}
    </button>
    {#if dropdown.open}
      <div class="repo-dropdown motion-popup" out:leaveCopy>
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
              class="repo-dropdown-item"
              class:active={samePath(repo.path, uiStore.activeRepo)}
              class:highlighted={showRepoFilter && i === repoHighlight}
              onclick={() => pickRepo(repo.path)}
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
    gap: 5px;
    padding: 0 10px;
    height: 26px;
    max-width: min(180px, 100%);
    background: rgba(128, 128, 128, 0.12);
    border: 1px solid rgba(128, 128, 128, 0.15);
    color: var(--text-primary);
    border-radius: 6px;
    font-size: inherit;
    font-weight: normal;
    cursor: default;
  }

  .repo-pill.clickable {
    cursor: pointer;
  }

  .repo-pill.clickable:hover {
    background: rgba(128, 128, 128, 0.2);
  }

  .repo-icon {
    font-size: 14px;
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
    font-size: 10px;
    opacity: 0.6;
    margin-left: -2px;
    /* The glyph is box-centred, but next to lowercase text the eye centres on
       the x-height, which sits lower, so the chevron reads as floating high.
       Nudge it down to line up with the name. */
    transform: translateY(1px);
  }

  .repo-dropdown {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    min-width: 160px;
    max-width: calc(100vw - 32px);
    background: var(--vscode-menu-background, var(--bg-secondary));
    border: 1px solid var(--vscode-menu-border, var(--border-color));
    border-radius: 6px;
    padding: 4px;
    z-index: 100;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
    /* Cap the height so long repo lists scroll instead of running off the
       webview (issue #121); only the list scrolls, the filter stays pinned. */
    display: flex;
    flex-direction: column;
    max-height: min(400px, calc(100vh - 60px));
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .repo-dropdown {
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.1);
  }

  .repo-dropdown-list {
    overflow-y: auto;
    min-height: 0;
  }

  .repo-filter-wrap {
    padding: 2px 2px 6px;
    margin-bottom: 4px;
    border-bottom: 1px solid var(--border-color);
    flex-shrink: 0;
  }

  .repo-dropdown-empty {
    padding: 5px 10px;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .repo-dropdown-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 5px 10px;
    font-size: inherit;
    color: var(--vscode-menu-foreground, var(--text-primary));
    background: transparent;
    border-radius: 4px;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }

  .repo-dropdown-item:hover,
  .repo-dropdown-item.highlighted {
    background: var(--vscode-menu-selectionBackground, rgba(128, 128, 128, 0.2));
    color: var(--vscode-menu-selectionForeground, var(--text-primary));
  }

  .repo-dropdown-item .codicon {
    font-size: 14px;
    width: 14px;
    flex-shrink: 0;
  }

  .repo-dropdown-item-name {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @media (max-width: 420px) {
    .repo-pill { padding: 0 6px; }
  }

  @media (max-width: 340px) {
    .repo-chevron { display: none; }
  }
</style>
