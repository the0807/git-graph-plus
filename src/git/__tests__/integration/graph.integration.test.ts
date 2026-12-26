import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import { CHECKED_OUT } from '../../source-filter';
import { buildFullGraph } from '../../git-graph-builder';
import { TempRepo, commit, createTempRepo, runGit } from './helpers';

/**
 * End-to-end pipeline: real `git log` output → parser → graph builder.
 * Verifies layout invariants on representative repository topologies.
 */
describe('Graph pipeline integration', () => {
  let repo: TempRepo;
  let svc: GitService;

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
  });
  afterEach(() => repo.cleanup());

  it('produces one dot and zero links for a linear chain', async () => {
    commit(repo.path, 'c1');
    commit(repo.path, 'c2');
    commit(repo.path, 'c3');
    const commits = await svc.log();
    const g = buildFullGraph(commits);

    expect(g.dots.length).toBe(commits.length);
    expect(g.links.length).toBe(0); // linear chain has no merge links
    expect(g.commitLeftMargin.length).toBe(commits.length);
    // Every dot sits at the same x for a single-rail chain.
    const xs = new Set(g.dots.map(d => d.center.x));
    expect(xs.size).toBe(1);
  });

  it('tells how far down the graph a commit is, under the same filters', async () => {
    const base = commit(repo.path, 'base');
    runGit(repo.path, ['checkout', '-b', 'feature']);
    const onFeature = commit(repo.path, 'on feature', { 'f.txt': '1\n' });
    runGit(repo.path, ['checkout', 'main']);
    commit(repo.path, 'on main', { 'm.txt': '1\n' });
    const listed = (await svc.log()).map(c => c.hash);
    for (const hash of [base, onFeature]) expect(await svc.logPosition(hash, {})).toBe(listed.indexOf(hash));
    expect(await svc.logPosition(onFeature, { branches: ['main'] })).toBeNull();
    expect(await svc.logPosition(base, { limit: 2 })).toBeNull();
    // A stash's base that no branch has is in the graph too.
    runGit(repo.path, ['checkout', 'feature']);
    commit(repo.path, 'dropped', { 'd.txt': '1\n' });
    const dropped = runGit(repo.path, ['rev-parse', 'HEAD']).trim();
    writeFileSync(join(repo.path, 'd.txt'), '2\n');
    runGit(repo.path, ['stash']);
    runGit(repo.path, ['reset', '--hard', 'HEAD~1']);
    expect(await svc.logPosition(dropped, {})).not.toBeNull();
  });

  it('a log of the checked-out branch follows a checkout, also of a commit (#137)', async () => {
    const subjects = async () => (await svc.log({ branches: [CHECKED_OUT] })).map(c => c.subject);
    expect(await svc.existingRefs([CHECKED_OUT])).toEqual([]); // no commit yet
    commit(repo.path, 'base');
    runGit(repo.path, ['checkout', '-b', 'feature']);
    commit(repo.path, 'on feature', { 'f.txt': '1\n' });
    expect(await svc.existingRefs([CHECKED_OUT])).toEqual([CHECKED_OUT]);
    expect(await subjects()).toEqual(['on feature', 'base']);
    runGit(repo.path, ['checkout', 'main']);
    commit(repo.path, 'on main', { 'm.txt': '1\n' });
    expect(await subjects()).toEqual(['on main', 'base']);
    runGit(repo.path, ['checkout', '--detach', 'feature']);
    expect(await subjects()).toEqual(['on feature', 'base']);
  });

  it('renders a merge dot and at least two rails for a merge commit', async () => {
    commit(repo.path, 'base', { 'base.txt': 'b\n' });
    runGit(repo.path, ['checkout', '-b', 'feature']);
    commit(repo.path, 'feature 1', { 'f1.txt': '1\n' });
    commit(repo.path, 'feature 2', { 'f2.txt': '2\n' });
    runGit(repo.path, ['checkout', 'main']);
    commit(repo.path, 'main 2', { 'm2.txt': '2\n' });
    runGit(repo.path, ['merge', '--no-ff', '-m', 'merge', 'feature']);
    // Add a non-merge commit on top so the merge isn't HEAD — the builder
    // tags HEAD-tip dots as 'head' which would mask the merge classification.
    commit(repo.path, 'after merge', { 'after.txt': 'x\n' });

    const commits = await svc.log();
    const g = buildFullGraph(commits);

    expect(g.dots.length).toBe(commits.length);
    // The merge commit gets a dedicated 'merge' classification.
    const mergeIdx = commits.findIndex(c => c.parents.length === 2);
    expect(mergeIdx).toBeGreaterThanOrEqual(0);
    expect(g.dots[mergeIdx].type).toBe('merge');
    // The feature branch path is created at the merge → at least one extra
    // rail beyond main exists. (Links only show up for *re-converging* rails
    // already alive in `unsolved`; a fresh merge parent gets its own path.)
    expect(g.paths.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps dot order aligned to commit order (regression for slice-based filter)', async () => {
    // The webview takes `dots.slice(startIndex, endIndex)` as the visible
    // subset, which only works if dots[i] corresponds to commits[i]. Guard
    // against any future builder change that breaks that 1:1 alignment.
    for (let i = 0; i < 8; i++) commit(repo.path, `c${i}`);
    const commits = await svc.log();
    const g = buildFullGraph(commits);

    expect(g.dots.length).toBe(commits.length);
    // dots[i].center.y === i + 0.5 by builder construction (offsetY starts
    // at -0.5 and increments by UNIT_H=1 per commit).
    for (let i = 0; i < commits.length; i++) {
      expect(g.dots[i].center.y).toBeCloseTo(i + 0.5, 5);
    }
  });

  it("marks only the HEAD tip's dot as head", async () => {
    commit(repo.path, 'c1');
    commit(repo.path, 'c2');
    const commits = await svc.log();
    const g = buildFullGraph(commits);

    expect(g.dots.map(d => d.type === 'head')).toEqual([true, false]);
  });

  it('handles diamond topology (two branches that re-converge)', async () => {
    commit(repo.path, 'A', { 'a.txt': 'a\n' });
    runGit(repo.path, ['checkout', '-b', 'left']);
    commit(repo.path, 'L', { 'left.txt': 'l\n' });
    runGit(repo.path, ['checkout', '-b', 'right', 'main']);
    commit(repo.path, 'R', { 'right.txt': 'r\n' });
    runGit(repo.path, ['checkout', 'main']);
    runGit(repo.path, ['merge', '--no-ff', '-m', 'M-left', 'left']);
    runGit(repo.path, ['merge', '--no-ff', '-m', 'M-right', 'right']);

    const commits = await svc.log();
    const g = buildFullGraph(commits);
    const x = (subject: string) => g.dots[commits.findIndex(c => c.subject === subject)].center.x;

    // The merges and the shared base stay on the first rail; each side
    // branch gets a rail of its own beside it.
    expect(x('M-left')).toBe(x('A'));
    expect(x('M-right')).toBe(x('A'));
    expect(x('L')).toBeGreaterThan(x('A'));
    expect(x('R')).toBeGreaterThan(x('A'));
  });
});
