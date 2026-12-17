import { describe, it, expect, vi } from 'vitest';

vi.mock('vscode', () => {
  const uri = (fsPath: string, extra: Record<string, string> = {}) => ({
    scheme: 'file', fsPath, path: fsPath, query: '', ...extra,
    with(change: Record<string, string>) { return uri(this.fsPath, { ...extra, ...change }); },
  });
  return { Uri: { file: (p: string) => uri(p) } };
});

import { toGitUri } from '../git-uri';

describe('toGitUri', () => {
  it('builds the git: URI the built-in Git extension understands', () => {
    const u = toGitUri('/repo/src/a.ts', 'HEAD') as unknown as { scheme: string; fsPath: string; query: string };
    expect(u.scheme).toBe('git');
    expect(u.fsPath).toBe('/repo/src/a.ts');
    expect(JSON.parse(u.query)).toEqual({ path: '/repo/src/a.ts', ref: 'HEAD' });
  });
});
