import { afterEach, beforeEach, expect, it } from 'vitest';
import { refPill } from '../ref-pill';
import { branchStore } from '../stores/branches.svelte';

beforeEach(() => { branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }]; });
afterEach(() => { branchStore.remotes = []; });

it('tells the kinds of refs apart by their icon', () => {
  const HASH = 'a'.repeat(40);
  expect(['refs/heads/x', 'x', 'refs/remotes/origin/x', 'refs/tags/x', HASH].map(ref => refPill(ref).icon))
    .toEqual(['git-branch', 'git-branch', 'cloud', 'tag', 'git-commit']);
});

it('says the whole name of a remote branch in the tooltip', () => {
  expect(refPill('refs/remotes/origin/a/b')).toEqual({ icon: 'cloud', label: 'a/b', tip: 'origin/a/b' });
  expect(refPill('refs/heads/a/b')).toEqual({ icon: 'git-branch', label: 'a/b', tip: null });
});
