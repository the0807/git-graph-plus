import { describe, it, expect } from 'vitest';
import * as path from 'path';
import { resolveRepoRelativePath, assertSafeArgPath } from '../path-validation';

const repo = path.resolve('/tmp/repo');

describe('resolveRepoRelativePath', () => {
  it('resolves a path inside the repo, relative or absolute', () => {
    const inside = path.join(repo, 'src', 'index.ts');
    expect(resolveRepoRelativePath(repo, 'src/index.ts', 'op')).toBe(inside);
    expect(resolveRepoRelativePath(repo, inside, 'op')).toBe(inside);
    expect(resolveRepoRelativePath(repo, '.', 'op')).toBe(repo);
  });

  it('accepts a file or folder whose name starts with two dots', () => {
    expect(resolveRepoRelativePath(repo, '..notes', 'op')).toBe(path.join(repo, '..notes'));
    expect(resolveRepoRelativePath(repo, '..cache/a.txt', 'op')).toBe(path.join(repo, '..cache/a.txt'));
  });

  it('rejects a path that leaves the repo', () => {
    for (const p of ['..', '../etc/passwd', 'a/../../b', '/etc/passwd']) {
      expect(() => resolveRepoRelativePath(repo, p, 'op'), p).toThrow(/escapes repository/);
    }
  });

  it('rejects an empty path and a non-string', () => {
    for (const p of ['', undefined, 123]) {
      expect(() => resolveRepoRelativePath(repo, p, 'op')).toThrow(/Invalid path/);
    }
  });
});

describe('assertSafeArgPath', () => {
  it('passes a safe path on, and rejects an option-like, empty or non-string one', () => {
    expect(assertSafeArgPath('foo/bar', 'op')).toBe('foo/bar');
    expect(() => assertSafeArgPath('--upload-pack=evil', 'op')).toThrow(/must not start with '-'/);
    expect(() => assertSafeArgPath('', 'op')).toThrow(/Invalid path/);
    expect(() => assertSafeArgPath(undefined, 'op')).toThrow(/Invalid path/);
  });
});
