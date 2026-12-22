import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import { readConflictState } from '../conflict-state';
import { localRepoHost } from '../../git/local-repo-host';
import type { OperationType } from '../../git/types';

let repo: string;
beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'ggp-conflict-'));
  mkdirSync(path.join(repo, '.git'));
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

const git = (files: string[], type: OperationType | null) => ({
  repoHost: localRepoHost,
  getConflictFiles: vi.fn(async () => files),
  getOperationState: vi.fn(async () => ({ type })),
});

describe('readConflictState', () => {
  it('runs no git without known conflicts or operation markers', async () => {
    const g = git(['a'], 'merge');
    expect(await readConflictState(g, repo, [])).toEqual({ kind: 'none' });
    expect(g.getConflictFiles).not.toHaveBeenCalled();
  });

  it('reports a new conflict once a marker exists', async () => {
    writeFileSync(path.join(repo, '.git', 'MERGE_HEAD'), 'x\n');
    expect(await readConflictState(git(['a', 'b'], 'merge'), repo, [])).toEqual({
      kind: 'conflict', operation: 'merge', known: ['a', 'b'],
      files: [{ path: 'a', resolved: false }, { path: 'b', resolved: false }],
    });
  });

  it('keeps the known files and marks the ones no longer conflicting', async () => {
    const state = await readConflictState(git(['b'], 'merge'), repo, ['a', 'b']);
    expect(state).toEqual({
      kind: 'conflict', operation: 'merge', known: ['a', 'b'],
      files: [{ path: 'a', resolved: true }, { path: 'b', resolved: false }],
    });
  });

  it('reports a rebase stopped at an edit step', async () => {
    mkdirSync(path.join(repo, '.git', 'rebase-merge'));
    expect(await readConflictState(git([], 'rebase'), repo, [])).toEqual({ kind: 'none' });
    writeFileSync(path.join(repo, '.git', 'rebase-merge', 'stopped-sha'), 'x\n');
    expect(await readConflictState(git([], 'rebase'), repo, [])).toEqual({ kind: 'paused', operation: 'rebase' });
  });

  it('reports a cherry-pick whose stopped commit was committed elsewhere, with more to apply', async () => {
    const g = { repoHost: localRepoHost, getConflictFiles: vi.fn(async () => []), getOperationState: vi.fn(async () => ({ type: 'cherry-pick' as const, betweenCommits: true as const })) };
    mkdirSync(path.join(repo, '.git', 'sequencer'));
    expect(await readConflictState(g, repo, [])).toEqual({ kind: 'paused', operation: 'cherry-pick' });
    expect(await readConflictState(g, repo, ['a'])).toEqual({ kind: 'paused', operation: 'cherry-pick' });
  });

  it('reports a cherry-pick stopped at an empty commit, but not a resolved conflict or a revert --no-commit', async () => {
    writeFileSync(path.join(repo, '.git', 'CHERRY_PICK_HEAD'), 'x\n');
    expect(await readConflictState(git([], 'cherry-pick'), repo, [])).toEqual({ kind: 'paused', operation: 'cherry-pick' });
    expect(await readConflictState(git([], 'cherry-pick'), repo, ['a'])).toEqual({ kind: 'none' });
    expect(await readConflictState(git([], 'revert'), repo, [])).toEqual({ kind: 'none' });
  });

  it('keeps a conflict that has no operation (a stash apply) until every file is resolved', async () => {
    expect(await readConflictState(git(['b'], null), repo, ['a', 'b'])).toEqual({
      kind: 'conflict', operation: 'local-changes', known: ['a', 'b'],
      files: [{ path: 'a', resolved: true }, { path: 'b', resolved: false }],
    });
  });

  it('reports a known conflict whose operation ended elsewhere', async () => {
    expect(await readConflictState(git([], null), repo, ['a'])).toEqual({ kind: 'ended' });
  });
});
