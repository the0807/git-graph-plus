import { describe, it, expect, vi, beforeEach } from 'vitest';

const H = vi.hoisted(() => ({
  terminals: [] as Array<{ name: string; exitStatus: unknown; creationOptions: { cwd?: unknown } }>,
  createTerminal: vi.fn((options: { name: string; cwd: string }) => ({ name: options.name, exitStatus: undefined, creationOptions: options })),
}));
vi.mock('vscode', () => ({
  window: {
    get terminals() { return H.terminals; },
    createTerminal: H.createTerminal,
  },
}));

import { repoTerminal } from '../repo-terminal';

describe('repoTerminal', () => {
  beforeEach(() => { H.terminals = []; H.createTerminal.mockClear(); });

  it('reuses the live terminal opened in the same repository', () => {
    const existing = { name: 'Rebase', exitStatus: undefined, creationOptions: { cwd: '/repo/' } };
    H.terminals = [existing];
    expect(repoTerminal('Rebase', '/repo')).toBe(existing);
    expect(H.createTerminal).not.toHaveBeenCalled();
  });

  it('opens a new one rather than reuse a terminal left in another repository', () => {
    H.terminals = [{ name: 'Rebase', exitStatus: undefined, creationOptions: { cwd: '/old' } }];
    repoTerminal('Rebase', '/repo');
    expect(H.createTerminal).toHaveBeenCalledWith({ name: 'Rebase', cwd: '/repo' });
  });

  it('matches a folder given as a Uri, and skips a terminal that has exited', () => {
    H.terminals = [{ name: 'Rebase', exitStatus: { code: 0 }, creationOptions: { cwd: { fsPath: '/repo' } } }];
    repoTerminal('Rebase', '/repo');
    expect(H.createTerminal).toHaveBeenCalledTimes(1);
    const live = { name: 'Rebase', exitStatus: undefined, creationOptions: { cwd: { fsPath: '/repo' } } };
    H.terminals = [live];
    expect(repoTerminal('Rebase', '/repo')).toBe(live);
  });
});
