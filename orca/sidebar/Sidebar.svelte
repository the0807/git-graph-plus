<script lang="ts">
  import { tick, untrack } from 'svelte';
  import ContextMenu, { type MenuItem } from '../../webview-ui/src/components/common/ContextMenu.svelte';
  import { ifCut, tooltip } from '../../webview-ui/src/lib/actions/tooltip';
  import { visibleRowRange } from '../../webview-ui/src/lib/graph-viewport';
  import { followMotionSetting } from '../../webview-ui/src/lib/motion.svelte';
  import { surfaceFailure } from '../../webview-ui/src/lib/utils/surface';
  import type { SidebarMenus } from '../menus.mjs';
  import type { ServerProblem, SidebarView } from '../worker/protocol';
  import { text } from '../worker/strings';
  import { inlineActions, menuItems, titleButtons, viewName } from './menu';
  import type { SidebarItem, SidebarModel } from './model.svelte';
  import ServerPicker from './ServerPicker.svelte';
  import { rem, scaledRow } from '../../webview-ui/src/lib/ui-scale.svelte';

  /** As in VS Code's trees. */
  const rowHeight = $derived(scaledRow(22));

  interface Props {
    model: SidebarModel;
    menus: SidebarMenus;
    language: string;
    actions: {
      toggle(view: SidebarView, id: string | null, open: boolean): void;
      run(command: string, view: SidebarView, id: string | null): void;
      click(view: SidebarView, id: string): void;
      retry(): void;
      chooseServer(choice: string | null): Promise<ServerProblem | null>;
      copy(text: string): void;
    };
  }

  let { model, menus, language, actions }: Props = $props();

  followMotionSetting();

  let treeEl: HTMLDivElement | undefined = $state();
  let scrollTop = $state(0);
  let viewportHeight = $state(0);
  let focused = $state(false);
  let activeKey = $state<string | null>(null);
  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);

  const items = $derived(model.items);
  /** The item the keys act on: the first when the last one is gone. */
  const activeIndex = $derived(Math.max(0, items.findIndex(i => i.key === activeKey)));
  const range = $derived(visibleRowRange(scrollTop, viewportHeight, rowHeight, items.length));

  $effect(() => {
    if (!treeEl) return;
    const el = treeEl;
    viewportHeight = el.clientHeight;
    const observer = new ResizeObserver(() => { viewportHeight = el.clientHeight; });
    observer.observe(el);
    return () => observer.disconnect();
  });

  $effect(() => {
    const key = model.revealed;
    if (key === null) return;
    untrack(() => {
      const index = items.findIndex(i => i.key === key);
      if (index >= 0) scrollTo(index);
    });
  });

  function scrollTo(index: number) {
    if (!treeEl) return;
    const top = index * rowHeight;
    const { clientHeight } = treeEl;
    if (top < treeEl.scrollTop) treeEl.scrollTop = top;
    else if (top + rowHeight > treeEl.scrollTop + clientHeight) treeEl.scrollTop = top + rowHeight - clientHeight;
    scrollTop = treeEl.scrollTop;
  }

  function moveTo(index: number) {
    const next = Math.min(Math.max(index, 0), items.length - 1);
    activeKey = items[next].key;
    scrollTo(next);
  }

  function setOpen({ view, row }: SidebarItem, open: boolean) {
    if (!row) model.setSectionOpen(view, open);
    actions.toggle(view, row?.id ?? null, open);
  }

  /** A click, or Enter. */
  function activate(item: SidebarItem) {
    activeKey = item.key;
    if (item.open !== undefined) setOpen(item, !item.open);
    else if (item.row?.hasCommand) actions.click(item.view, item.row.id);
  }

  function openMenu(item: SidebarItem, x: number, y: number) {
    const { view, row } = item;
    activeKey = item.key;
    if (!row) return;
    const entries = menuItems(menus, view, row, language, command => actions.run(command, view, row.id));
    if (entries.length) menu = { x, y, items: entries };
  }

  async function openActiveMenu() {
    scrollTo(activeIndex);
    // The row may only now be in the page.
    await tick();
    const rect = document.getElementById(rowId(activeIndex))?.getBoundingClientRect();
    if (rect) openMenu(items[activeIndex], rect.left + 24, rect.bottom);
  }

  function onContextMenu(event: MouseEvent, item?: SidebarItem) {
    event.preventDefault();
    if (!item) return;
    event.stopPropagation();
    openMenu(item, event.clientX, event.clientY);
  }

  function onKeydown(event: KeyboardEvent) {
    // A button in the tree has its own keys.
    if (event.target !== treeEl) return;
    const item = items[activeIndex];
    switch (event.key) {
      case 'ArrowDown': moveTo(activeIndex + 1); break;
      case 'ArrowUp': moveTo(activeIndex - 1); break;
      case 'Home': moveTo(0); break;
      case 'End': moveTo(items.length - 1); break;
      case 'PageDown': moveTo(activeIndex + Math.max(1, Math.floor(viewportHeight / rowHeight) - 1)); break;
      case 'PageUp': moveTo(activeIndex - Math.max(1, Math.floor(viewportHeight / rowHeight) - 1)); break;
      case 'ArrowRight':
        if (item.open === false) setOpen(item, true);
        else if (item.open && items[activeIndex + 1]?.level > item.level) moveTo(activeIndex + 1);
        break;
      case 'ArrowLeft':
        if (item.open) setOpen(item, false);
        else {
          const parent = items.findLastIndex((other, i) => i < activeIndex && other.level < item.level);
          if (parent >= 0) moveTo(parent);
        }
        break;
      case 'Enter':
      case ' ': activate(item); break;
      case 'ContextMenu': surfaceFailure(openActiveMenu()); break;
      case 'F10':
        if (!event.shiftKey) return;
        surfaceFailure(openActiveMenu());
        break;
      default: return;
    }
    event.preventDefault();
  }

  const rowId = (index: number) => `gg-item-${index}`;
</script>

{#snippet buttons(list: ReturnType<typeof titleButtons>, view: SidebarView, id: string | null)}
  <span class="actions">
    {#each list as { command, icon, label } (command)}
      <button
        type="button" class="action codicon codicon-{icon}" aria-label={label} use:tooltip={label}
        onclick={event => { event.stopPropagation(); actions.run(command, view, id); }}
      ></button>
    {/each}
  </span>
{/snippet}

{#if model.repo !== null}
  <div class="panel">
    {#if model.server}
      <div class="server">
        <i class="icon codicon codicon-remote"></i>
        {#if model.server.kind === 'paired'}
          <span class="text" use:tooltip={model.server.name ? model.server.command ?? undefined : ifCut(model.server.command ?? '')}>{model.server.name ?? model.server.command}</span>
        {:else}
          <span class="text">{model.server.chosen}</span>
        {/if}
        <button
          type="button" class="action codicon codicon-gear" aria-label={text('changeServer', language)} use:tooltip={text('changeServer', language)}
          onclick={() => surfaceFailure(actions.chooseServer(null))}
        ></button>
      </div>
    {/if}
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div
      class="tree" class:focused role="tree" aria-label="Git Graph+" tabindex="0" bind:this={treeEl}
      aria-activedescendant={rowId(activeIndex)}
      onscroll={() => { scrollTop = treeEl?.scrollTop ?? 0; }}
      onfocus={() => { focused = true; }} onblur={() => { focused = false; }}
      onkeydown={onKeydown} oncontextmenu={event => onContextMenu(event)}
    >
      <div class="rows" role="presentation" style="height: {items.length * rowHeight}px">
        {#each items.slice(range.start, range.end) as item, i (item.key)}
          {@const index = range.start + i}
          {@const { view, row } = item}
          <!-- The tree has the keys (aria-activedescendant). -->
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
          <div
            id={rowId(index)} class="row" class:section={!row} class:active={index === activeIndex}
            role="treeitem" aria-level={item.level} aria-expanded={item.open} aria-selected={index === activeIndex}
            aria-posinset={item.position} aria-setsize={item.siblings}
            style="top: {index * rowHeight}px; padding-left: {rem(row ? 8 + row.depth * 8 : 2)}"
            onclick={() => activate(item)} oncontextmenu={event => onContextMenu(event, item)}
          >
            <i class="twistie codicon motion-chevron" class:codicon-chevron-right={item.open !== undefined} class:open={item.open}></i>
            {#if row}
              {#if row.icon}<i class="icon codicon codicon-{row.icon}"></i>{/if}
              <span class="text" use:tooltip={row.tooltip === row.label ? ifCut(row.tooltip) : row.tooltip}>
                <span class="label">{row.label}</span>{#if row.description}<span class="description">{row.description}</span>{/if}
              </span>
              {@const inline = inlineActions(menus, view, row, language)}
              {#if inline.length}{@render buttons(inline, view, row.id)}{/if}
            {:else}
              <span class="text"><span class="label">{viewName(menus, view, language)}</span></span>
              {#if item.open}{@render buttons(titleButtons(menus, view, model.hasUpstream, language), view, null)}{/if}
            {/if}
          </div>
        {/each}
      </div>
    </div>
  </div>
{:else if model.problem !== null}
  <div class="empty">
    <p>{model.problem}</p>
    <div class="buttons">
      <button type="button" class="primary" onclick={() => actions.retry()}>{text('tryAgain', language)}</button>
      {#if model.server}
        <button type="button" onclick={() => surfaceFailure(actions.chooseServer(null))}>{text('chooseOtherServer', language)}</button>
      {/if}
    </div>
  </div>
{:else if model.server}
  {#key model.server}
    <ServerPicker server={model.server} {language} onChoose={actions.chooseServer} onRetry={actions.retry} onCopy={actions.copy} />
  {/key}
{:else}
  <div class="empty-state motion-wait"><span class="spinner" role="status" aria-label={text('loading', language)}></span></div>
{/if}

{#if menu}
  <ContextMenu x={menu.x} y={menu.y} items={menu.items} compact onClose={() => { menu = null; }} />
{/if}

<style>
  /* The page's own color is the editor's. */
  :global(body) { background: var(--vscode-sideBar-background); }

  .panel { height: 100vh; display: flex; flex-direction: column; }

  .server {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    padding: 0.4rem 0.8rem 0.4rem 1.8rem;
    font-size: var(--text-sm);
    color: var(--vscode-descriptionForeground);
  }

  .tree {
    flex: 1;
    min-height: 0;
    overflow: hidden auto;
    outline: none;
    font-size: var(--text-base);
    user-select: none;
  }

  .rows { position: relative; }

  .row {
    position: absolute;
    left: 0;
    right: 0;
    height: 2.2rem;
    line-height: 2.2rem;
    box-sizing: border-box;
    padding-right: 0.8rem;
    display: flex;
    align-items: center;
    cursor: pointer;
  }

  .row:hover { background: var(--vscode-list-hoverBackground); }
  .tree.focused .row.active { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }

  /* A line parts the views, as VS Code does. */
  .section:not(:first-child)::before {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 1px;
    background: var(--border-color);
  }

  .section .label {
    font-size: var(--text-sm);
    font-weight: 600;
  }

  .twistie { width: 1.6rem; flex-shrink: 0; text-align: center; }
  .icon { margin-right: 0.6rem; flex-shrink: 0; }

  .text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .description {
    margin-left: 0.6rem;
    font-size: var(--text-sm);
    color: var(--vscode-descriptionForeground);
  }

  /* Out of the way until needed, but still there for the Tab key. */
  .actions { display: flex; flex-shrink: 0; width: 0; overflow: hidden; opacity: 0; }
  .row:hover .actions,
  .tree.focused .row.active .actions,
  .actions:focus-within { width: auto; overflow: visible; opacity: 1; }

  .action {
    padding: 0.2rem;
    margin-left: 0.2rem;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    cursor: pointer;
  }

  .action:hover { background: var(--vscode-toolbar-hoverBackground); }

  .action:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }

  .empty { max-height: 100vh; overflow-y: auto; padding: 1.2rem 1.6rem; font-size: var(--text-base); }
  .empty p { margin: 0 0 1.2rem; overflow-wrap: anywhere; }
  .buttons { display: flex; flex-wrap: wrap; gap: 0.8rem; }
</style>
