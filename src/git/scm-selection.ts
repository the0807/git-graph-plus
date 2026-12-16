/** A disposable and an event, in the shape VS Code's API uses. */
interface Disposable { dispose(): unknown }
type Event<T> = (listener: (e: T) => unknown) => Disposable;

/** The parts of a built-in `vscode.git` repository this module reads. */
export interface ScmRepository {
  rootUri: { fsPath: string };
  ui: { selected: boolean; onDidChange: Event<void> };
}

export interface ScmRepositories {
  repositories: ScmRepository[];
  onDidOpenRepository: Event<ScmRepository>;
  onDidCloseRepository?: Event<ScmRepository>;
}

/**
 * Calls `onSelected` with a repository's root whenever the user selects it in
 * the Source Control view. Each repository's listener is released when the
 * repository closes, so opening and closing many (worktrees, submodules,
 * folders) doesn't pile listeners up for the whole session.
 */
export function followScmSelection(api: ScmRepositories, onSelected: (repoPath: string) => void): Disposable {
  const watched = new Map<ScmRepository, Disposable>();
  const watch = (repo: ScmRepository) => {
    if (watched.has(repo)) return;
    watched.set(repo, repo.ui.onDidChange(() => {
      if (repo.ui.selected) onSelected(repo.rootUri.fsPath);
    }));
  };
  for (const repo of api.repositories) watch(repo);
  const subs: Disposable[] = [api.onDidOpenRepository(watch)];
  if (api.onDidCloseRepository) {
    subs.push(api.onDidCloseRepository(repo => {
      watched.get(repo)?.dispose();
      watched.delete(repo);
    }));
  }
  return {
    dispose() {
      for (const d of subs) d.dispose();
      for (const d of watched.values()) d.dispose();
      watched.clear();
    },
  };
}
