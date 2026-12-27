import { describe, it, expect, beforeEach, vi } from 'vitest';
import { graphColorsStore } from '../graph-colors.svelte';
import { commitStore } from '../commits.svelte';
import { DEFAULT_GRAPH_COLORS, DEFAULT_LIGHT_GRAPH_COLORS, SCHEME_ROLE_COLORS, resolveGraphColor } from '../../utils/graph-color';
import type { Commit, GraphDotData } from '../../types';

function commit(hash: string): Commit {
  return {
    hash, abbreviatedHash: hash, subject: '', body: '', parents: [], refs: [],
    author: { name: 'A', email: 'a@x', date: '2024-01-01T00:00:00Z' },
    committer: { name: 'A', email: 'a@x', date: '2024-01-01T00:00:00Z' },
  };
}

function dot(color: number, colorOverride?: string): GraphDotData {
  return { center: { x: 0, y: 0 }, color, colorOverride, type: 'default' };
}

describe('graphColorsStore', () => {
  beforeEach(() => {
    graphColorsStore.set([...DEFAULT_GRAPH_COLORS]);
  });

  it('has the palette for the theme shown, also after it changes; one of the user\'s own is for both', async () => {
    const stop = graphColorsStore.followTheme();
    try {
      for (const name of ['vscode-light', 'vscode-high-contrast-light']) {
        graphColorsStore.set([]);
        document.body.classList.add(name);
        await vi.waitFor(() => expect(graphColorsStore.palette).toEqual(DEFAULT_LIGHT_GRAPH_COLORS));
        graphColorsStore.set(['#123456']);
        expect(graphColorsStore.palette).toEqual(['#123456']);
        graphColorsStore.set(['#111111'], undefined, ['#222222']);
        expect(graphColorsStore.palette).toEqual(['#222222']);
        document.body.classList.remove(name);
        await vi.waitFor(() => expect(graphColorsStore.palette).toEqual(['#111111']));
      }
    } finally {
      stop();
    }
  });

  it('starts with the default palette', async () => {
    // A freshly loaded module, not the instance the beforeEach just set.
    vi.resetModules();
    const fresh = await import('../graph-colors.svelte');
    expect(fresh.graphColorsStore.palette).toEqual(DEFAULT_GRAPH_COLORS);
  });

  it('updates the palette and changes the resolved color', () => {
    const before = resolveGraphColor(graphColorsStore.palette, 0);
    graphColorsStore.set(['#000000', '#ffffff']);
    expect(graphColorsStore.palette).toEqual(['#000000', '#ffffff']);
    expect(resolveGraphColor(graphColorsStore.palette, 0)).toBe('#000000');
    expect(resolveGraphColor(graphColorsStore.palette, 0)).not.toBe(before);
    // index wraps around the new (shorter) palette
    expect(resolveGraphColor(graphColorsStore.palette, 3)).toBe('#ffffff');
  });

  it('falls back to the default palette when set to an empty array', () => {
    graphColorsStore.set([]);
    expect(graphColorsStore.palette).toEqual(DEFAULT_GRAPH_COLORS);
  });

  it('still lets a pattern override win over the palette', () => {
    graphColorsStore.set(['#000000']);
    expect(resolveGraphColor(graphColorsStore.palette, 0, '#abcdef')).toBe('#abcdef');
  });

  it('exposes the role colors and the first palette color as CSS variables', () => {
    graphColorsStore.set(['#123456', '#654321'], SCHEME_ROLE_COLORS.colorblind);
    expect(graphColorsStore.cssVars).toEqual({
      '--role-source': SCHEME_ROLE_COLORS.colorblind.source,
      '--role-target': SCHEME_ROLE_COLORS.colorblind.target,
      '--role-tag': SCHEME_ROLE_COLORS.colorblind.tag,
      '--role-worktree': SCHEME_ROLE_COLORS.colorblind.worktree,
      '--role-branch': '#123456',
    });
  });

  it('goes back to the default role colors when a message carries none', () => {
    graphColorsStore.set([...DEFAULT_GRAPH_COLORS], SCHEME_ROLE_COLORS.highContrast);
    graphColorsStore.set([...DEFAULT_GRAPH_COLORS]);
    expect(graphColorsStore.roles).toEqual(SCHEME_ROLE_COLORS.default);
  });

  describe('laneColorOf', () => {
    beforeEach(() => {
      commitStore.setData({ commits: [commit('a'), commit('b')], dots: [dot(0), dot(3, '#abcdef')] });
    });

    it("gives a loaded commit its lane's color from the current palette", () => {
      graphColorsStore.set(['#111111', '#222222']);
      expect(graphColorsStore.laneColorOf('a')).toBe('#111111');
      graphColorsStore.set(['#333333']);
      expect(graphColorsStore.laneColorOf('a')).toBe('#333333');
    });

    it('lets a branch color rule win, as the graph does', () => {
      expect(graphColorsStore.laneColorOf('b')).toBe('#abcdef');
    });

    it('has no color for a commit the log has not loaded', () => {
      expect(graphColorsStore.laneColorOf('zzz')).toBeUndefined();
    });
  });
});
