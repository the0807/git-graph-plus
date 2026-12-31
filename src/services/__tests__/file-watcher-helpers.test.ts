import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { classifyPath, refreshScopeFor, scmStateSignature, mayHaveOperationInProgress } from '../file-watcher-helpers';
import { localRepoHost } from '../../git/local-repo-host';

describe('classifyPath', () => {
  const gitDir = '/repo/.git';
  const commonDir = '/repo/.git';

  it('sorts the files of a gitdir into refs, status, operation and unknown', () => {
    const expected = {
      HEAD: 'refs',
      'refs/heads/main': 'refs',
      'refs/tags/v1.0': 'refs',
      'packed-refs': 'refs',
      config: 'refs', // adding or removing a remote changes which refs show
      'worktrees/feat/HEAD': 'refs',
      BISECT_START: 'refs',
      index: 'status',
      MERGE_HEAD: 'operation',
      REBASE_HEAD: 'operation',
      'objects/aa/bb': 'unknown',
      'hooks/pre-commit': 'unknown',
    };
    expect(Object.fromEntries(Object.keys(expected).map(name => [name, classifyPath(`${gitDir}/${name}`, gitDir, commonDir)])))
      .toEqual(expected);
  });

  it('classifies the reftable list as refs, in the main gitdir and a linked worktree', () => {
    expect(classifyPath('/repo/.git/reftable/tables.list', gitDir, commonDir)).toBe('refs');
    const wtGitDir = '/repo/.git/worktrees/feat';
    expect(classifyPath(`${wtGitDir}/reftable/tables.list`, wtGitDir, commonDir)).toBe('refs');
    expect(classifyPath('/repo/.git/reftable/tables.list', wtGitDir, commonDir)).toBe('refs');
    expect(classifyPath('/repo/.git/reftable/tables.list.lock', gitDir, commonDir)).toBe('ignore');
  });

  it('ignores git lockfiles (the rename to the real file fires its own event)', () => {
    // A no-op `git fetch` still creates and deletes refs/remotes/<r>/HEAD.lock,
    // which used to force a full refresh on every autofetch.
    expect(classifyPath('/repo/.git/refs/remotes/origin/HEAD.lock', gitDir, commonDir)).toBe('ignore');
    expect(classifyPath('/repo/.git/refs/heads/main.lock', gitDir, commonDir)).toBe('ignore');
  });

  it('does not match siblings that merely share a prefix with refs/worktrees', () => {
    // `startsWith('refs')` used to also catch these.
    expect(classifyPath('/repo/.git/refspec', gitDir, commonDir)).toBe('unknown');
    expect(classifyPath('/repo/.git/worktrees-backup', gitDir, commonDir)).toBe('unknown');
  });

  it('uses commonDir when a path is outside gitDir (linked worktree case)', () => {
    // For a linked worktree: HEAD/index live in the worktree gitdir,
    // refs/config live in the main gitdir. classify should route both.
    const wtGit = '/main/.git/worktrees/feat';
    const main = '/main/.git';
    expect(classifyPath('/main/.git/worktrees/feat/HEAD', wtGit, main)).toBe('refs');
    expect(classifyPath('/main/.git/worktrees/feat/index', wtGit, main)).toBe('status');
    expect(classifyPath('/main/.git/refs/heads/main', wtGit, main)).toBe('refs');
    expect(classifyPath('/main/.git/config', wtGit, main)).toBe('refs');
  });
});

describe('refreshScopeFor', () => {
  it('reads everything again, except where only the uncommitted row can have changed', () => {
    expect(refreshScopeFor('refs')).toBe('full');
    expect(refreshScopeFor('unknown')).toBe('full');
    expect(refreshScopeFor('status')).toBe('status');
    // The watchers report a merge that also changed the files as this alone.
    expect(refreshScopeFor('operation')).toBe('status');
  });
});

describe('scmStateSignature', () => {
  const ch = (p: string, status = 7) => ({ uri: { fsPath: p }, status });
  const empty = { indexChanges: [], workingTreeChanges: [], mergeChanges: [] };

  it('is stable across runs with the same changes in another order', () => {
    const a = scmStateSignature({ ...empty, workingTreeChanges: [ch('/r/a'), ch('/r/b')] });
    const b = scmStateSignature({ ...empty, workingTreeChanges: [ch('/r/b'), ch('/r/a')] });
    expect(a).toBe(b);
  });

  it('changes when a file is added, staged or changes status', () => {
    const base = scmStateSignature({ ...empty, workingTreeChanges: [ch('/r/a')] });
    expect(scmStateSignature({ ...empty, workingTreeChanges: [ch('/r/a')], untrackedChanges: [ch('/r/new')] })).not.toBe(base);
    expect(scmStateSignature({ ...empty, indexChanges: [ch('/r/a')] })).not.toBe(base);
    expect(scmStateSignature({ ...empty, workingTreeChanges: [ch('/r/a', 6)] })).not.toBe(base);
  });
});

describe('mayHaveOperationInProgress', () => {
  let gitDir: string;
  beforeEach(() => { gitDir = mkdtempSync(join(tmpdir(), 'fwh-op-')); });
  afterEach(() => { rmSync(gitDir, { recursive: true, force: true }); });

  it('is false for a clean gitdir', async () => {
    expect(await mayHaveOperationInProgress(localRepoHost, gitDir, gitDir)).toBe(false);
  });

  it('ignores the REBASE_HEAD git leaves behind after a finished rebase', async () => {
    writeFileSync(join(gitDir, 'REBASE_HEAD'), 'abc\n');
    expect(await mayHaveOperationInProgress(localRepoHost, gitDir, gitDir)).toBe(false);
  });

  it.each(['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'SQUASH_MSG'])('sees %s', async (marker) => {
    writeFileSync(join(gitDir, marker), 'x\n');
    expect(await mayHaveOperationInProgress(localRepoHost, gitDir, gitDir)).toBe(true);
  });

  it.each(['rebase-merge', 'rebase-apply'])('sees a running rebase (%s)', async (dir) => {
    mkdirSync(join(gitDir, dir));
    expect(await mayHaveOperationInProgress(localRepoHost, gitDir, gitDir)).toBe(true);
  });

  it('always says yes with the reftable backend, whose refs are not files', async () => {
    const common = mkdtempSync(join(tmpdir(), 'fwh-common-'));
    try {
      mkdirSync(join(common, 'reftable'));
      expect(await mayHaveOperationInProgress(localRepoHost, gitDir, common)).toBe(true);
    } finally {
      rmSync(common, { recursive: true, force: true });
    }
  });
});
