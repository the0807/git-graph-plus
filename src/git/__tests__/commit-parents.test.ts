import { expect, it, vi } from 'vitest';
import { GitCommits } from '../git-commits';

it('reads the parents of the commit in view once, until a refresh', async () => {
  const exec = vi.fn(async () => 'p1 p2\n');
  const commits = new GitCommits({ exec } as unknown as ConstructorParameters<typeof GitCommits>[0]);
  const [a, b] = ['a'.repeat(40), 'b'.repeat(40)];
  for (const hash of [a, a, b, a]) expect(await commits.commitParents(hash)).toEqual(['p1', 'p2']);
  expect(exec).toHaveBeenCalledTimes(3);
  commits.forgetParents();
  exec.mockRejectedValueOnce(new Error('connection lost'));
  expect(await commits.commitParents(a)).toEqual([]);
  // Neither a failure nor what a name stood for is kept.
  expect(await commits.commitParents(a)).toEqual(['p1', 'p2']);
  exec.mockClear();
  for (let i = 0; i < 2; i++) await commits.commitParents('main');
  expect(exec).toHaveBeenCalledTimes(2);
});
