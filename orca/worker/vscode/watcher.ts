import { join } from 'path';
import { EventEmitter, type Event } from './events';
import type { FileEvent } from './folder-poll';
import { watchFolder } from './folder-watch';
import { Uri } from './uri';

export class RelativePattern {
  readonly base: string;
  constructor(base: string | Uri, readonly pattern: string) {
    this.base = typeof base === 'string' ? base : base.fsPath;
  }
}

export interface FileSystemWatcher {
  readonly onDidCreate: Event<Uri>;
  readonly onDidChange: Event<Uri>;
  readonly onDidDelete: Event<Uri>;
  dispose(): void;
}

/** VS Code's glob syntax as far as the extension uses it: `**`, `*` and `{a,b}`. */
export function globToRegExp(glob: string): RegExp {
  const source = glob.replace(/\*\*|\*|\{[^}]*\}|[.+?^$()|[\]\\]/g, token => {
    if (token === '**') return '.*';
    if (token === '*') return '[^/]*';
    if (token.startsWith('{')) return `(?:${token.slice(1, -1).split(',').map(s => s.replace(/[.+?^$()|[\]\\]/g, '\\$&')).join('|')})`;
    return `\\${token}`;
  });
  return new RegExp(`^${source}$`, 's');
}

/** One watch per folder, shared by the patterns under it. */
class FolderWatch {
  readonly events = new EventEmitter<FileEvent>();
  users = 0;
  private readonly watched: { dispose(): void };

  constructor(folder: string) {
    this.watched = watchFolder(folder, event => this.events.fire(event));
  }

  close(): void {
    this.watched.dispose();
  }
}

const folders = new Map<string, FolderWatch>();

export function createFileSystemWatcher(pattern: RelativePattern): FileSystemWatcher {
  const { base } = pattern;
  const matches = globToRegExp(pattern.pattern);
  let folder = folders.get(base);
  if (!folder) folders.set(base, folder = new FolderWatch(base));
  const shared = folder;
  shared.users++;

  const emitters = { create: new EventEmitter<Uri>(), change: new EventEmitter<Uri>(), delete: new EventEmitter<Uri>() };
  const subscription = shared.events.event(({ file, kind }) => {
    if (matches.test(file)) emitters[kind].fire(Uri.file(join(base, file)));
  });
  let disposed = false;
  return {
    onDidCreate: emitters.create.event,
    onDidChange: emitters.change.event,
    onDidDelete: emitters.delete.event,
    dispose() {
      if (disposed) return;
      disposed = true;
      subscription.dispose();
      if (--shared.users > 0) return;
      shared.close();
      if (folders.get(base) === shared) folders.delete(base);
    },
  };
}
