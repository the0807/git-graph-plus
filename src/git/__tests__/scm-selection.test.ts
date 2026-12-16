import { describe, it, expect, vi } from 'vitest';
import { followScmSelection, type ScmRepository } from '../scm-selection';

function emitter<T>() {
  const listeners = new Set<(e: T) => unknown>();
  return {
    event: (l: (e: T) => unknown) => { listeners.add(l); return { dispose: () => listeners.delete(l) }; },
    fire: (e: T) => { for (const l of [...listeners]) l(e); },
    get count() { return listeners.size; },
  };
}

function repo(path: string) {
  const change = emitter<void>();
  const r: ScmRepository = { rootUri: { fsPath: path }, ui: { selected: false, onDidChange: change.event } };
  return { r, select: () => { r.ui.selected = true; change.fire(); }, change };
}

describe('followScmSelection', () => {
  it('reports a selected repository, open at start or opened later', () => {
    const a = repo('/a');
    const b = repo('/b');
    const open = emitter<ScmRepository>();
    const onSelected = vi.fn();
    followScmSelection({ repositories: [a.r], onDidOpenRepository: open.event }, onSelected);
    open.fire(b.r);
    a.select();
    b.select();
    expect(onSelected.mock.calls).toEqual([['/a'], ['/b']]);
  });

  it('releases a repository listener when the repository closes', () => {
    const a = repo('/a');
    const open = emitter<ScmRepository>();
    const close = emitter<ScmRepository>();
    const onSelected = vi.fn();
    followScmSelection({ repositories: [a.r], onDidOpenRepository: open.event, onDidCloseRepository: close.event }, onSelected);
    expect(a.change.count).toBe(1);
    close.fire(a.r);
    expect(a.change.count).toBe(0);
    a.select();
    expect(onSelected).not.toHaveBeenCalled();
  });

  it('releases everything on dispose', () => {
    const a = repo('/a');
    const open = emitter<ScmRepository>();
    const close = emitter<ScmRepository>();
    const sub = followScmSelection({ repositories: [a.r], onDidOpenRepository: open.event, onDidCloseRepository: close.event }, vi.fn());
    sub.dispose();
    expect([a.change.count, open.count, close.count]).toEqual([0, 0, 0]);
  });
});
