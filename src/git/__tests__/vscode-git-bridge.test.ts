import { describe, it, expect, vi, beforeEach } from 'vitest';

type Listener = () => void;
const h = vi.hoisted(() => ({
  api: null as null | {
    repositories: unknown[];
    onDidOpenRepository: (cb: (repo: unknown) => void) => { dispose(): void };
  },
  openListeners: [] as Array<(repo: unknown) => void>,
}));

vi.mock('vscode', () => ({
  extensions: {
    getExtension: () => (h.api ? { isActive: true, exports: { getAPI: () => h.api } } : undefined),
  },
}));

import { watchBuiltinGitStatus } from '../vscode-git-bridge';

function fakeRepo(root: string) {
  const listeners: Listener[] = [];
  const state = {
    indexChanges: [] as { uri: { fsPath: string }; status: number }[],
    workingTreeChanges: [] as { uri: { fsPath: string }; status: number }[],
    mergeChanges: [],
    untrackedChanges: [] as { uri: { fsPath: string }; status: number }[],
    onDidChange: (cb: Listener) => {
      listeners.push(cb);
      return { dispose: () => { listeners.splice(listeners.indexOf(cb), 1); } };
    },
  };
  return { rootUri: { fsPath: root }, state, fire: () => [...listeners].forEach(l => l()), listeners };
}

const flush = () => new Promise(r => setTimeout(r, 0));

describe('watchBuiltinGitStatus', () => {
  beforeEach(() => {
    h.openListeners.length = 0;
    h.api = {
      repositories: [],
      onDidOpenRepository: (cb) => {
        h.openListeners.push(cb);
        return { dispose() {} };
      },
    };
  });

  it('fires only when the change list differs from the last one seen', async () => {
    const repo = fakeRepo('/r');
    h.api!.repositories.push(repo, fakeRepo('/other'));
    const onChange = vi.fn();
    watchBuiltinGitStatus('/r', onChange);
    await flush();

    repo.fire(); // a status run that changed nothing
    expect(onChange).not.toHaveBeenCalled();

    repo.state.untrackedChanges.push({ uri: { fsPath: '/r/new.ts' }, status: 7 });
    repo.fire();
    expect(onChange).toHaveBeenCalledTimes(1);

    repo.fire(); // same list again
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('attaches once the repository opens later', async () => {
    const onChange = vi.fn();
    watchBuiltinGitStatus('/r', onChange);
    await flush();
    const repo = fakeRepo('/r');
    h.openListeners.forEach(cb => cb(repo));
    repo.state.workingTreeChanges.push({ uri: { fsPath: '/r/a.ts' }, status: 5 });
    repo.fire();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('stops listening after dispose, including before the API resolves', async () => {
    const repo = fakeRepo('/r');
    h.api!.repositories.push(repo);
    const sub = watchBuiltinGitStatus('/r', vi.fn());
    sub.dispose();
    await flush();
    expect(repo.listeners).toHaveLength(0);

    const sub2 = watchBuiltinGitStatus('/r', vi.fn());
    await flush();
    expect(repo.listeners).toHaveLength(1);
    sub2.dispose();
    expect(repo.listeners).toHaveLength(0);
  });

  it('is a no-op without the built-in git extension', async () => {
    h.api = null;
    const sub = watchBuiltinGitStatus('/r', vi.fn());
    await flush();
    expect(() => sub.dispose()).not.toThrow();
  });
});
