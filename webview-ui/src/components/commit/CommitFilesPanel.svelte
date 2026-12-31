<script lang="ts">
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import type { FileStatus } from '../../../../src/git/file-status';
  import { statusColor, statusLabel } from '../../lib/file-status';
  import { foldSlide } from '../../lib/fold-slide';
  import { t } from '../../lib/i18n/index.svelte';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import { uiPrefs } from '../../lib/stores/uiPrefs.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { ChangedFile, FileLines } from '../../lib/types';
  import type { CommitChanges } from '../../lib/utils/commit-changes.svelte';
  import type { CommitFileSelection } from '../../lib/utils/commit-file-selection.svelte';
  import type { FileTreeState } from '../../lib/utils/file-tree-state.svelte';
  import { folderKeysAbove, folderToToggle, type FileTreeNode } from '../../lib/utils/fileTree';
  import { lineCountsText } from '../../lib/utils/line-counts';
  import { afterTick } from '../../lib/utils/surface';
  import { isTypingInField } from '../../lib/utils/typing-target';
  import FileIcon from '../common/FileIcon.svelte';
  import LineCounts from '../common/LineCounts.svelte';
  import { rem } from '../../lib/ui-scale.svelte';

  // The changed files in the details panel, as a tree or a flat list.

  interface Props {
    changes: CommitChanges;
    /** The files listed, which can still be those of the commit before
     *  (`changes.loaded` says so); null while there are none to list. */
    files: readonly ChangedFile[] | null;
    /** One, or the staged files above the others, each then with a title. */
    trees: ReadonlyArray<{ title?: string; tree: FileTreeState }>;
    selection: CommitFileSelection;
    width: number;
    /** The combined layout: a click opens the diff in the editor. */
    combined: boolean;
    /** Whether Ctrl/Cmd-click on a folder selects its files. */
    canSelectFolders: boolean;
    /** The row a context menu is open on, outlined until the menu closes. */
    menuRow: string | null;
    onOpenDiff: (key: string) => void;
    onSortMenu: (e: MouseEvent) => void;
    onFileMenu: (e: MouseEvent, key: string) => void;
    onFolderMenu: (e: MouseEvent, node: FileTreeNode) => void;
  }

  let { changes, files, trees, selection, width, combined, canSelectFolders, menuRow, onOpenDiff, onSortMenu, onFileMenu, onFolderMenu }: Props = $props();

  const linesTip = $derived(uiPrefs.showFileLines ? t('details.hideFileLines') : t('details.showFileLines'));
  const isList = $derived(uiPrefs.fileViewMode === 'list');

  // Parent folder of the selected file: its children's guide at that level is
  // drawn highlighted, as in VS Code trees.
  let activeGuideDir = $derived.by(() => {
    const file = selection.current;
    const i = file?.lastIndexOf('/') ?? -1;
    return file && i >= 0 ? file.slice(0, i) : null;
  });

  // Another commit's files can have other folders open: those don't slide.
  let folding = false;
  function toggleFolder(tree: FileTreeState, path: string) {
    folding = true;
    tree.toggle(path);
    afterTick(() => { folding = false; });
  }

  function toggleGroup(tree: FileTreeState) {
    folding = true;
    tree.closed = !tree.closed;
    afterTick(() => { folding = false; });
  }

  function clickFolder(e: MouseEvent, tree: FileTreeState, node: FileTreeNode) {
    if ((e.ctrlKey || e.metaKey) && canSelectFolders) selection.toggleFolder(node);
    else toggleFolder(tree, node.path);
  }

  /** What the letter stands for, and the lines while the row doesn't show them. */
  const statusTip = (status: FileStatus, lines: FileLines | undefined): string =>
    lines && !uiPrefs.showFileLines && lines.added + lines.deleted > 0 ? `${statusLabel(status)}\n${lineCountsText(lines)}` : statusLabel(status);

  /** What a click does, below the whole path of a file whose name is cut. */
  const rowTip = (path: string) => (row: HTMLElement): string => {
    const action = combined ? t('details.clickToOpen') : t('details.dblClickToOpen');
    return ifCut(path)(row) ? `${path}\n${action}` : action;
  };

  /** Only while the panel is too narrow for the label. */
  const updateTip = (button: HTMLElement): string =>
    button.querySelector<HTMLElement>('.update-label')?.offsetWidth ? '' : t('details.changedRefresh');

  // Keyboard navigation while a file is selected (CommitGraph leaves plain arrows
  // alone while uiStore.commitFileSelected is set):
  //   ↑/↓ step through the visible file rows (tree or list order) instead of
  //       changing the commit.
  //   ←/→ fold/unfold the folders holding the selected file, like the graph's
  //       merge folding (#95): ← collapses the innermost visible ancestor folder,
  //       → expands the outermost collapsed one.
  let filesListEl = $state<HTMLElement | null>(null);

  // Another list starts at its top.
  $effect(() => { if (changes.loaded && filesListEl) filesListEl.scrollTop = 0; });

  function handleFileNavKey(e: KeyboardEvent) {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    if (!selection.current || !uiStore.commitFileSelected || !filesListEl) return;
    if (modalStore.anyOpen || uiStore.multiSelectArmed || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (isTypingInField()) return;

    const { current } = selection;
    const tree = trees.find(each => each.tree.prefix && current.startsWith(each.tree.prefix))?.tree ?? trees[trees.length - 1].tree;
    const ancestors = isList ? [] : folderKeysAbove(tree.tree, current.slice(tree.prefix.length));
    const firstCollapsed = ancestors.findIndex(k => !tree.expanded.has(k));

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (tree.closed) {
        if (e.key === 'ArrowRight') toggleGroup(tree);
        return;
      }
      const dir = folderToToggle(ancestors, tree.expanded, e.key === 'ArrowRight' ? 'expand' : 'collapse');
      if (dir) toggleFolder(tree, dir);
      return;
    }

    // The selected row may be hidden in a collapsed folder: step from that
    // folder's row instead.
    const rows = Array.from(filesListEl.querySelectorAll<HTMLElement>('[data-file-key], [data-dir-key]'))
      // Those of a folder that is still closing are inert.
      .filter(r => !r.closest('[inert]'));
    let idx = rows.findIndex(r => r.dataset.fileKey === selection.current);
    if (idx < 0 && firstCollapsed >= 0) {
      idx = rows.findIndex(r => r.dataset.dirKey === tree.prefix + ancestors[firstCollapsed]);
    }
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    let next: HTMLElement | undefined;
    for (let i = idx < 0 ? 0 : idx + step; i >= 0 && i < rows.length; i += step) {
      if (rows[i].dataset.fileKey !== undefined) { next = rows[i]; break; }
    }
    if (!next) return;
    // Reuse the row's click handler so selection and diff loading stay in one place.
    next.click();
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  }
</script>

<svelte:window onkeydown={handleFileNavKey} />

<div class="files-panel" style="width: {rem(width)}">
  <div class="files-header">
    <span class="files-header-label">{t('details.files')}{#if combined && files}<span class="tab-count count-pill motion-content">{files.length}</span>{/if}
      {#if changes.totalLines}<LineCounts {...changes.totalLines} />{/if}
    </span>
    {#if changes.outdated}
      <button class="update-btn motion-content" aria-label={t('details.changedRefresh')} use:tooltip={updateTip} onclick={() => changes.showUpdate()}>
        <i class="codicon codicon-refresh" aria-hidden="true"></i><span class="update-label">{t('details.changedRefresh')}</span>
      </button>
    {/if}
    <button
      class="files-header-btn files-lines-btn icon-btn"
      class:active={uiPrefs.showFileLines}
      aria-pressed={uiPrefs.showFileLines}
      aria-label={linesTip}
      use:tooltip={linesTip}
      onclick={() => uiPrefs.set({ showFileLines: !uiPrefs.showFileLines })}
    >
      <i class="codicon codicon-diff-single"></i>
    </button>
    {#if isList}
      <button
        class="files-header-btn files-sort-btn icon-btn"
        aria-label={t('details.sortBy')}
        use:tooltip={t('details.sortBy')}
        onclick={onSortMenu}
      >
        <i class="codicon codicon-list-ordered"></i>
      </button>
    {/if}
    <button
      class="files-header-btn icon-btn"
      aria-label={isList ? t('details.viewAsTree') : t('details.viewAsList')}
      use:tooltip={isList ? t('details.viewAsTree') : t('details.viewAsList')}
      onclick={() => uiPrefs.set({ fileViewMode: isList ? 'tree' : 'list' })}
    >
      <i class="codicon" class:codicon-list-flat={!isList} class:codicon-list-tree={isList}></i>
    </button>
  </div>
  <div
    class="files-list"
    bind:this={filesListEl}
    inert={files !== null && !changes.loaded}
    use:fadeOnChange={files !== null}
    class:guides-always={uiStore.treeIndentGuides === 'always'}
    class:guides-hover={uiStore.treeIndentGuides === 'onHover'}
  >
    <!-- VS Code-style indent guides: one line per ancestor tree row, under
         that row's chevron (twistie box center = 8 + level * indent + 8; the chevron is nudged 3px right, as in VS Code).
         `ancestors` holds the paths of the folder rows above, not path
         segments: a compacted chain (a/b/c) is one row, so one guide. -->
    {#snippet indentGuides(tree: FileTreeState, ancestors: string[])}
      {#if !isList && uiStore.treeIndentGuides !== 'none'}
        {#each ancestors as dir, i (dir)}
          <span class="indent-guide" class:active={tree.prefix + dir === activeGuideDir} style="left: {rem(16 + i * uiStore.treeIndent)};" aria-hidden="true"></span>
        {/each}
      {/if}
    {/snippet}
    {#snippet commitFileRow(tree: FileTreeState, node: { path: string; name: string; status?: FileStatus }, ancestors: string[], dir: string | null)}
      {@const key = tree.prefix + node.path}
      {@const lines = changes.linesOf(key)}
      <button
        class="file-item"
        data-file-key={key}
        class:selected={selection.paths.has(key)}
        class:context-active={menuRow === key}
        style="padding-left: {rem(8 + ancestors.length * uiStore.treeIndent)};"
        onclick={(e) => selection.clickFile(e, key)}
        ondblclick={() => { if (combined) return; selection.cancelCollapse(); onOpenDiff(key); }}
        use:tooltip={rowTip(node.path)}
        oncontextmenu={(e) => onFileMenu(e, key)}
      >
        {@render indentGuides(tree, ancestors)}
          <span class="twistie"></span>
          <FileIcon path={node.path} />
        <span class="file-name truncate">{node.name}</span>
        {#if dir}
          <span class="file-dir truncate">{dir}</span>
        {/if}
        {#if changes.lfsFileSet.has(node.path)}
          <span class="lfs-badge" class:locked={changes.lfsLockMap.has(node.path)} use:tooltip={changes.lfsLockMap.has(node.path) ? t('lfs.locked', { owner: changes.lfsLockMap.get(node.path) ?? '' }) : undefined}>
            {#if changes.lfsLockMap.has(node.path)}<i class="codicon codicon-lock"></i>{/if}
            LFS
          </span>
        {/if}
        {#if lines && uiPrefs.showFileLines}<span class="file-lines"><LineCounts added={lines.added} deleted={lines.deleted} plain /></span>{/if}
        {#if node.status}
          <span class="file-status" style="--status-color: {statusColor(node.status)}" use:tooltip={statusTip(node.status, lines)}>{node.status}</span>
        {/if}
      </button>
    {/snippet}
    {#snippet renderTree(tree: FileTreeState, nodes: FileTreeNode[], ancestors: string[])}
      {#each nodes as node}
        {#if node.isFile}
          {@render commitFileRow(tree, node, ancestors, null)}
        {:else}
          <button
            class="dir-item"
            data-dir-key={tree.prefix + node.path}
            class:selected={tree.isFolderSelected(node, selection.paths)}
            class:context-active={menuRow === tree.prefix + node.path}
            style="padding-left: {rem(8 + ancestors.length * uiStore.treeIndent)};"
            onclick={(e) => clickFolder(e, tree, node)}
            oncontextmenu={(e) => onFolderMenu(e, node)}
          >
            {@render indentGuides(tree, ancestors)}
            <span class="twistie"><i class="codicon codicon-chevron-right motion-chevron" class:open={tree.expanded.has(node.path)}></i></span>
            <FileIcon path={node.path} folder expanded={tree.expanded.has(node.path)} />
            <span class="dir-name" use:tooltip={node.name.includes('/') ? node.path : undefined}>{node.name}</span>
          </button>
          {#if tree.expanded.has(node.path)}
            <div transition:foldSlide={{ on: () => folding }}>
              {@render renderTree(tree, node.children, [...ancestors, node.path])}
            </div>
          {/if}
        {/if}
      {/each}
    {/snippet}
    {#if !files}
      <div class="empty-state motion-wait"><span class="spinner"></span> {t('common.loading')}</div>
    {:else if files.length === 0}
      <div class="empty-state">{t('details.noFiles')}</div>
    {:else}
      {#each trees as { title, tree } (tree)}
        {#if title && tree.count > 0}
          <button class="files-group" aria-expanded={!tree.closed} onclick={() => toggleGroup(tree)}>
            <span class="twistie"><i class="codicon codicon-chevron-right motion-chevron" class:open={!tree.closed}></i></span>
            {title}<span class="count-pill">{tree.count}</span>
          </button>
        {/if}
        {#if !tree.closed}
          <div transition:foldSlide={{ on: () => folding }}>
            {#if isList}
              {#each tree.list as f (f.path)}
                {@render commitFileRow(tree, f, [], f.dir)}
              {/each}
            {:else}
              {@render renderTree(tree, tree.tree, [])}
            {/if}
          </div>
        {/if}
      {/each}
    {/if}
  </div>
</div>

<style>
  .files-panel {
    flex-shrink: 0;
    /* However wide it was made, the diff keeps some room. */
    max-width: 50%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .files-header {
    container: files-header / inline-size;
    display: flex;
    align-items: center;
    flex-shrink: 0;
    height: var(--list-header-height);
    padding: 0 0.4rem 0 1.2rem;
    border-bottom: 1px solid var(--border-color);
  }

  .files-header-label {
    display: flex;
    /* One line high: what has no room goes to the next, out of sight. */
    flex-wrap: wrap;
    align-items: center;
    column-gap: 0.8rem;
    flex: 1;
    min-width: 0;
    height: 2rem;
    line-height: 2rem;
    overflow: hidden;
    white-space: nowrap;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
  }

  /* The files there have changed since: a look is due. */
  .update-btn {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-shrink: 0;
    height: 2.2rem;
    padding: 0 0.6rem;
    border: none;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--status-warning);
    font-size: var(--text-sm);
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--motion-hover);
  }

  .update-btn:hover { background: var(--fill); }

  .update-btn:focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: -1px;
  }

  @container files-header (max-width: 23rem) {
    .update-label { display: none; }
  }

  .files-group {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    padding: 0.3rem 1.2rem 0.3rem 0.8rem;
    border: none;
    background: transparent;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
    cursor: pointer;
  }

  .files-group:hover { background: var(--bg-hover); }

  .files-list {
    overflow-y: auto;
    flex: 1;
  }

  .file-item, .dir-item {
    position: relative;
    display: flex;
    align-items: center;
    /* VS Code tree geometry: 16px twistie + 6px, 16px icon + 6px. */
    gap: 0.6rem;
    width: 100%;
    padding: 0.3rem 1.2rem;
    text-align: left;
    background: transparent;
    color: var(--text-primary);
    border: none;
    border-radius: 0;
    cursor: pointer;
  }

  .file-item:hover, .dir-item:hover { background: var(--bg-hover); }

  .file-item.selected,
  .dir-item.selected {
    background: var(--bg-selected);
    color: var(--text-selected);
    /* High contrast themes have no selection background. */
    outline: 1px solid var(--vscode-contrastActiveBorder, transparent);
    outline-offset: -1px;
  }

  /* Inside the row, as the list cuts what is around it; after the selection's. */
  :is(.file-item, .dir-item, .files-group):focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: -1px;
  }

  /* Right-clicked row stays outlined while its context menu is open (mirrors the
     commit graph's right-click highlight) so it's clear which row the menu acts on. */
  .file-item.context-active, .dir-item.context-active {
    outline: 1px solid var(--vscode-focusBorder, #007fd4);
    outline-offset: -1px;
  }

  .dir-item {
    color: var(--text-secondary);
    font-weight: normal;
    font-size: inherit;
  }

  .file-name { font-weight: normal; min-width: 0; }

  .twistie {
    width: 1.6rem;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    /* VS Code's .monaco-tl-twistie nudges the chevron 3px right (visual only),
       so the guide at 16 + level * indent sits just left of the chevron center. */
    transform: translateX(3px);
  }

  /* Same rules as VS Code's tree: guides are transparent until the list is
     hovered ('onHover') or always ('always'), then use the inactive stroke; the
     selected file's parent guide always shows in the full stroke. */
  .indent-guide {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 0;
    border-left: 1px solid transparent;
    transition: border-color var(--motion-hover);
    pointer-events: none;
  }

  .files-list.guides-hover:hover .indent-guide,
  .files-list.guides-always .indent-guide {
    border-color: var(--vscode-tree-inactiveIndentGuidesStroke, rgba(88, 88, 88, 0.4));
  }

  .files-list .indent-guide.active {
    border-color: var(--vscode-tree-indentGuidesStroke, #585858);
  }

  .file-dir {
    /* Only the room the name leaves: a shrinking one would cut the name too. */
    flex: 1 1 0;
    min-width: 0;
    font-size: 0.9em;
    color: var(--vscode-descriptionForeground, var(--text-secondary));
  }

  .file-item.selected .file-dir { color: inherit; opacity: 0.8; }

  /* A compacted chain (a/b/c) can be long: truncate, full path in the tooltip. */
  .dir-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .file-status {
    color: var(--status-color);
    /* The letters are not equally wide: centered, they line up. */
    width: 1.6rem;
    margin-left: auto;
    text-align: center;
    /* A capital is as tall as the tallest letters of a name: smaller, and not bold, they look alike. */
    font-size: 0.85em;
    flex-shrink: 0;
  }

  .lfs-badge {
    display: flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0 0.4rem;
    font-size: var(--text-xs);
    border-radius: var(--radius-small);
    /* Only a lock has a color: it can keep the file from being pushed. */
    background: var(--fill);
    color: var(--text-secondary);
    margin-left: auto;
    flex-shrink: 0;
  }

  .file-lines {
    display: flex;
    flex-shrink: 0;
    margin-left: auto;
  }

  .lfs-badge + .file-lines,
  .file-lines + .file-status {
    margin-left: 0;
  }

  .lfs-badge + .file-status {
    margin-left: 0.6rem;
  }

  .lfs-badge.locked {
    background: color-mix(in srgb, var(--status-attention) 15%, transparent);
    color: var(--status-attention);
  }

  .lfs-badge i {
    font-size: 1em;
  }

  /* The selection's color may be its own. */
  .file-item.selected .lfs-badge { color: inherit; }
</style>
