import { describe, it, expect, vi } from 'vitest';

vi.mock('vscode', () => {
  class EventEmitter {
    private listeners: Array<(arg: unknown) => void> = [];
    event = (cb: (arg: unknown) => void) => { this.listeners.push(cb); return { dispose: () => {} }; };
    fire = (arg?: unknown) => { this.listeners.forEach(l => l(arg)); };
    dispose = () => { this.listeners = []; };
  }
  class TreeItem { constructor(public label: string) {} }
  return { EventEmitter, TreeItem };
});

import * as vscode from 'vscode';
import { CachedTreeProvider } from '../cached-tree-provider';
import type { GitService } from '../../git/git-service';
import type { BranchData } from '../../git/types';

/** A view over git's tag names: the smallest real subclass. */
class NamesProvider extends CachedTreeProvider<string[], vscode.TreeItem> {
  constructor(git: GitService) { super(git, 'names'); }
  protected read(): Promise<string[]> { return this.gitService.tags().then(tags => tags.map(t => t.name)); }
  protected pick(data: BranchData): string[] { return data.tags.map(t => t.name); }
  protected apply(names: string[]): void { this.roots = names.map(n => new vscode.TreeItem(n)); }
  getChildren(): Promise<vscode.TreeItem[]> { return this.rootItems(); }
}

/** A git service whose tags() answers only when the test says so. */
function deferredService() {
  const answers: Array<(names: string[]) => void> = [];
  const git = {
    tags: vi.fn(() => new Promise(resolve => {
      answers.push(names => resolve(names.map(name => ({ name, hash: 'h', isAnnotated: false }))));
    })),
  } as unknown as GitService;
  return { git, answers };
}

const labels = async (p: NamesProvider) => (await p.getChildren()).map(i => i.label);
const panelData = (tag: string) => ({ tags: [{ name: tag, hash: 'h', isAnnotated: false }] }) as unknown as BranchData;

describe('CachedTreeProvider', () => {
  it('drops a refresh that a repo switch overtook', async () => {
    const old = deferredService();
    const p = new NamesProvider(old.git);
    const refresh = p.refresh();
    p.setGitService(deferredService().git);
    p.show(panelData('new-repo'));
    old.answers[0](['old-repo']);
    await refresh;
    expect(await labels(p)).toEqual(['new-repo']);
  });

  it('drops a refresh that the graph panel\'s newer data overtook', async () => {
    const svc = deferredService();
    const p = new NamesProvider(svc.git);
    const refresh = p.refresh();
    p.show(panelData('newer'));
    svc.answers[0](['older']);
    await refresh;
    expect(await labels(p)).toEqual(['newer']);
  });

  it('drops a first read that a repo switch overtook', async () => {
    const old = deferredService();
    const p = new NamesProvider(old.git);
    const first = p.getChildren();
    p.setGitService(deferredService().git);
    old.answers[0](['old-repo']);
    expect(await first).toEqual([]);
    p.show(panelData('new-repo'));
    expect(await labels(p)).toEqual(['new-repo']);
  });

  it('shares a pending refresh with the first read instead of asking git twice', async () => {
    const svc = deferredService();
    const p = new NamesProvider(svc.git);
    const refresh = p.refresh();
    const first = p.getChildren();
    svc.answers[0](['v1']);
    await refresh;
    expect((await first).map(i => i.label)).toEqual(['v1']);
    expect(svc.git.tags).toHaveBeenCalledTimes(1);
  });

  it('keeps the last good list when a refresh fails', async () => {
    const git = { tags: vi.fn().mockResolvedValueOnce([{ name: 'v1', hash: 'h', isAnnotated: false }]).mockRejectedValue(new Error('boom')) } as unknown as GitService;
    const p = new NamesProvider(git);
    await p.refresh();
    await p.refresh();
    expect(await labels(p)).toEqual(['v1']);
  });

  it('drops the nested caches when it shows the graph panel\'s data, as a refresh does', () => {
    const cleared = vi.fn();
    class Nested extends NamesProvider { protected clearDetails(): void { cleared(); } }
    const p = new Nested(deferredService().git);
    p.show(panelData('v1'));
    expect(cleared).toHaveBeenCalledTimes(1);
  });
});
