import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { basename, join } from 'path';
import { commit, initRepo, runGit } from '../../../src/git/__tests__/integration/helpers';
import { resolveGitDirs } from '../../../src/git/git-dirs';
import { parseViewFile } from '../protocol';
import { ensureViewFile, LinkedViewFileError } from '../view-file';

let root: string;
let repo: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ggp-view-')));
  repo = join(root, 'repo');
  initRepo(repo);
  commit(repo, 'first', { 'a.txt': 'a\n' });
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const status = (path: string) => runGit(path, ['status', '--porcelain']);
const excludeLines = (path: string) => readFileSync(join(resolveGitDirs(path).commonDir, 'info', 'exclude'), 'utf8').split('\n');

describe('ensureViewFile', () => {
  it('puts the file inside .git', async () => {
    const file = await ensureViewFile(repo, repo);
    expect(file).toBe('.git/git-graph-plus/repo.gitgraphplus');
    expect(JSON.parse(readFileSync(join(repo, file), 'utf8'))).toEqual({ version: 1, repo, folder: repo });
    expect(status(repo)).toBe('');
  });

  it('uses an ignored folder in a linked worktree', async () => {
    const worktree = join(root, 'wt');
    runGit(repo, ['worktree', 'add', '-q', worktree]);
    writeFileSync(join(repo, '.git', 'info', 'exclude'), '*.log'); // no newline at the end
    expect(await ensureViewFile(worktree, worktree)).toBe('.git-graph-plus/wt.gitgraphplus');
    await ensureViewFile(worktree, worktree);
    expect(excludeLines(worktree)).toEqual(['*.log', '.git-graph-plus/', '']);
    expect(status(worktree)).toBe('');
  });

  it('keeps an exclude file in another encoding as it is', async () => {
    const worktree = join(root, 'wt');
    runGit(repo, ['worktree', 'add', '-q', worktree]);
    const eucKr = Buffer.from([0xc7, 0xd1, 0x2e, 0x74, 0x0a]);
    writeFileSync(join(repo, '.git', 'info', 'exclude'), eucKr);
    await ensureViewFile(worktree, worktree);
    expect(readFileSync(join(repo, '.git', 'info', 'exclude')).subarray(0, 5)).toEqual(eucKr);
  });

  // Windows lets only administrators make links.
  it.skipIf(process.platform === 'win32').each(['file', 'folder'])('does not write through a committed link: %s', async kind => {
    const target = join(root, 'target');
    mkdirSync(target);
    writeFileSync(join(target, 'wt.gitgraphplus'), 'precious');
    if (kind === 'folder') symlinkSync(target, join(repo, '.git-graph-plus'));
    else {
      mkdirSync(join(repo, '.git-graph-plus'));
      symlinkSync(join(target, 'wt.gitgraphplus'), join(repo, '.git-graph-plus', 'wt.gitgraphplus'));
    }
    runGit(repo, ['add', '-A']);
    runGit(repo, ['commit', '-q', '-m', 'link']);
    const worktree = join(root, 'wt');
    runGit(repo, ['worktree', 'add', '-q', worktree]);
    await expect(ensureViewFile(worktree, worktree)).rejects.toThrow(LinkedViewFileError);
    expect(readFileSync(join(target, 'wt.gitgraphplus'), 'utf8')).toBe('precious');
  });

  it('uses an ignored folder in a submodule', async () => {
    const parent = join(root, 'parent');
    initRepo(parent);
    runGit(parent, ['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', repo, 'sub']);
    rmSync(join(resolveGitDirs(join(parent, 'sub')).commonDir, 'info'), { recursive: true, force: true });
    expect(await ensureViewFile(join(parent, 'sub'), join(parent, 'sub'))).toBe('.git-graph-plus/sub.gitgraphplus');
    expect(status(join(parent, 'sub'))).toBe('');
  });

  it('corrects the file of a repository that was moved', async () => {
    mkdirSync(join(repo, '.git', 'git-graph-plus'));
    writeFileSync(join(repo, '.git', 'git-graph-plus', `${basename(repo)}.gitgraphplus`), '{"version":1,"repo":"/old"}\n');
    const file = await ensureViewFile(repo, repo);
    expect(JSON.parse(readFileSync(join(repo, file), 'utf8')).repo).toBe(repo);
  });

  it('keeps the file in the folder that is open, out of the repository\'s status', async () => {
    const folder = join(repo, 'packages', '한글 [a]');
    mkdirSync(folder, { recursive: true });
    const file = await ensureViewFile(folder, repo);
    expect(file).toBe('.git-graph-plus/한글 [a].gitgraphplus');
    expect(JSON.parse(readFileSync(join(folder, file), 'utf8'))).toEqual({ version: 1, repo, folder });
    expect(status(repo)).toBe('');
  });

  it('leaves the repositories of a folder of repositories alone', async () => {
    const before = readFileSync(join(repo, '.git', 'info', 'exclude'), 'utf8');
    const file = await ensureViewFile(root, repo);
    expect(JSON.parse(readFileSync(join(root, file), 'utf8'))).toEqual({ version: 1, repo, folder: root });
    expect(readFileSync(join(repo, '.git', 'info', 'exclude'), 'utf8')).toBe(before);
  });
});

describe('parseViewFile', () => {
  it('takes the repository for the folder in a file that names none', () => {
    expect(parseViewFile('{"version":1,"repo":"/a"}')).toEqual({ repo: '/a', folder: '/a' });
    expect(parseViewFile('{"version":1,"repo":"/a","folder":"/a/b"}')).toEqual({ repo: '/a', folder: '/a/b' });
    expect(parseViewFile('{"version":1,"repo":"/a","host":"ssh:1"}')).toEqual({ repo: '/a', folder: '/a', host: 'ssh:1' });
  });

  it.each(['', '[]', 'null', '{"version":1}', '{"repo":1}', '{"repo":"/a","folder":1}', '{"repo":"/a","host":1}'])('refuses %s', content => {
    expect(() => parseViewFile(content)).toThrow();
  });
});
