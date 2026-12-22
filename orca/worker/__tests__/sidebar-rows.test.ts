import { describe, it, expect, vi } from 'vitest';
import type { SidebarRow } from '../protocol';
import { RowTree } from '../sidebar-rows';
import { EventEmitter } from '../vscode/events';
import { TreeItem, TreeItemCollapsibleState } from '../vscode/tree';

class Folder extends TreeItem {
  children: Array<Folder | Branch> = [];
  constructor(label: string, readonly parent?: Folder) { super(label, TreeItemCollapsibleState.Collapsed); }
}
class Branch extends TreeItem {
  readonly branch: { name: string };
  constructor(name: string, label: string, readonly parent?: Folder) { super(label); this.branch = { name }; }
}

/** feat (folder) > feat/x (folder) > feat/x/y, and a branch called feat-like folder's label. */
function branches() {
  const feat = new Folder('feat');
  const x = new Folder('x', feat);
  const y = new Branch('feat/x/y', 'y', x);
  feat.children = [new Branch('feat/x2', 'x2', feat), x];
  x.children = [y];
  return { roots: [new Branch('main', 'main'), feat], y };
}

function setup(visible = true) {
  const state = branches();
  const changed = new EventEmitter<void>();
  const sent: Array<{ rows: SidebarRow[]; reveal?: string }> = [];
  const getChildren = vi.fn(async (element?: unknown) => (element instanceof Folder ? element.children : element ? [] : state.roots));
  const opened = new Set<string>();
  const tree = new RowTree(
    { onDidChangeTreeData: changed.event, getTreeItem: e => e as TreeItem, getChildren, getParent: e => (e as Folder).parent },
    { view: 'branches', opened, visible, send: (rows, reveal) => { sent.push({ rows, reveal }); } },
  );
  const ids = () => sent.at(-1)!.rows.map(r => `${'  '.repeat(r.depth)}${r.id}`);
  return { state, changed, sent, getChildren, opened, tree, ids };
}

describe('RowTree', () => {
  it('lists what is open, and keeps it open over a refresh', async () => {
    const { tree, ids, state, changed, sent } = setup();
    await tree.update();
    expect(ids()).toEqual(['branch:main', 'branches/feat']);
    await tree.setOpen('branches/feat', true);
    expect(ids()).toEqual(['branch:main', 'branches/feat', '  branch:feat/x2', '  branches/feat/x']);

    state.roots = branches().roots.slice(1);
    changed.fire();
    await vi.waitFor(() => expect(ids()).toEqual(['branches/feat', '  branch:feat/x2', '  branches/feat/x']));
    expect(await tree.find('branch:main')).toBeUndefined();
    expect((await tree.find('branch:feat/x2'))?.label).toBe('x2');
    const count = sent.length;
    await tree.update();
    expect(sent).toHaveLength(count);
  });

  it('opens the folders around the item it reveals', async () => {
    const { tree, state, sent, ids } = setup();
    await tree.reveal(state.y);
    expect(ids()).toContain('    branch:feat/x/y');
    expect(sent.at(-1)!.reveal).toBe('branch:feat/x/y');
  });

  it('reads nothing while its section is closed, and tells when it opens', async () => {
    const { tree, getChildren, changed, sent } = setup(false);
    const seen = vi.fn();
    tree.onDidChangeVisibility(seen);
    changed.fire();
    await tree.update();
    expect(getChildren).not.toHaveBeenCalled();
    tree.setVisible(true);
    expect(seen).toHaveBeenCalledWith({ visible: true });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
  });

  it('drops a slow read that a newer one has overtaken', async () => {
    const { tree, state, getChildren, sent } = setup();
    let finish = () => {};
    getChildren.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve([new Branch('old', 'old')]); }));
    const slow = tree.update();
    state.roots = [new Branch('new', 'new')];
    await tree.update();
    finish();
    await slow;
    expect(sent.map(s => s.rows.map(r => r.id))).toEqual([['branch:new']]);
  });
});
