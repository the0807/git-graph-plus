import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as path from 'path';
import type { GitService } from '../../git/git-service';
import type { OperationType } from '../../git/types';
import { ConflictView, type ConflictHost } from '../conflict-view';

/** One look at the repository: what it finds, once `end` is called. */
interface Look { files: string[]; type: OperationType | null; end?: () => void }

describe('ConflictView, asked again while it reads', () => {
  let posted: unknown[];
  let looks: Look[];
  let host: ConflictHost;
  let view: ConflictView;
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));
  const shown = (files: Record<string, boolean>, operation = 'merge') =>
    ({ type: 'conflictData', payload: { operation, files: Object.entries(files).map(([file, resolved]) => ({ path: file, resolved })) } });

  beforeEach(() => {
    posted = [];
    looks = [];
    let look: Look = { files: [], type: null };
    const gitService = {
      repoHost: { path, gitDirs: async () => ({ gitDir: '/r/.git', commonDir: '/r/.git' }), exists: async () => true },
      getConflictFiles: vi.fn(async () => {
        const mine = look = looks.shift()!;
        if ('end' in mine) await new Promise<void>(resolve => { mine.end = resolve; });
        return mine.files;
      }),
      getOperationState: vi.fn(async () => ({ type: look.type })),
    } as unknown as GitService;
    host = {
      gitService, repoPath: '/r',
      post: msg => { posted.push(msg); },
      postOperationComplete: operation => { posted.push(`${operation} complete`); },
    };
    view = new ConflictView(host);
  });

  it('ends with what the repository held last, however long an earlier look took', async () => {
    const slow: Look = { files: ['a', 'b'], type: 'merge', end: undefined };
    looks = [slow, { files: ['b'], type: 'merge' }, { files: [], type: null }];
    const asked = [view.show(), view.update(), view.sync()];
    await flush();
    slow.end!();
    await Promise.all(asked);
    expect(posted).toEqual([shown({ a: false, b: false }), shown({ a: true, b: false }), 'merge complete']);
    expect(view.files).toEqual([]);
  });

  it.each(['show', 'update', 'sync'] as const)('%s leaves out what it read before the operation was ended here', async (ask) => {
    const slow: Look = { files: ['a'], type: 'merge', end: undefined };
    looks = [slow];
    view.files = ['a'];
    const asked = view[ask]();
    await flush();
    view.files = [];
    slow.end!();
    await asked;
    expect(posted).toEqual([]);
    expect(view.files).toEqual([]);
  });

  it('goes on after a look that failed', async () => {
    vi.mocked(host.gitService.getConflictFiles).mockRejectedValueOnce(new Error('timed out'));
    looks = [{ files: ['a'], type: 'rebase' }];
    const failed = view.show();
    const next = view.show();
    await expect(failed).rejects.toThrow('timed out');
    expect(await next).toEqual({ type: 'rebase' });
    expect(posted).toEqual([shown({ a: false }, 'rebase')]);
  });
});
