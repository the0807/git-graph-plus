import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { GitService } from '../../git-service';
import { TempRepo, createTempRepo, runGit } from './helpers';

// #101: files stored in a legacy encoding (EUC-KR here) must show readable
// text in diffs, and patches built from them must keep the original bytes.
const euckr = (s: string): Buffer => {
  const map: Record<string, number[]> = { '한': [0xc7, 0xd1], '글': [0xb1, 0xdb], '안': [0xbe, 0xc8], '녕': [0xb3, 0xe7] };
  return Buffer.from([...s].flatMap(ch => map[ch] ?? [...Buffer.from(ch, 'ascii')]));
};

describe('GitService integration — non-UTF-8 file content (#101)', () => {
  let repo: TempRepo;
  let svc: GitService;

  const commitBytes = (message: string, file: string, bytes: Buffer): string => {
    writeFileSync(join(repo.path, file), bytes);
    runGit(repo.path, ['add', '-A']);
    runGit(repo.path, ['commit', '-m', message]);
    return runGit(repo.path, ['rev-parse', 'HEAD']).trim();
  };

  beforeEach(() => {
    repo = createTempRepo();
    svc = new GitService(repo.path);
    commitBytes('init', 'legacy.txt', euckr('a\n한글\n'));
  });
  afterEach(() => repo.cleanup());

  it('decodes commit diffs and file snapshots with the fallback encoding', async () => {
    svc.setFallbackEncoding('euckr');
    const hash = commitBytes('edit', 'legacy.txt', euckr('a\n안녕\n'));

    const [diff] = await svc.showCommitDiff(hash, 'legacy.txt');
    const lines = diff.hunks.flatMap(h => h.lines);
    expect(lines.find(l => l.type === 'delete')?.content).toBe('한글');
    expect(lines.find(l => l.type === 'add')?.content).toBe('안녕');
    expect(diff.content?.oldText).toBe('a\n한글\n');
    expect(diff.content?.newText).toBe('a\n안녕\n');
  });

  it('decodes working-tree diffs with the fallback encoding', async () => {
    svc.setFallbackEncoding('euc-kr');
    writeFileSync(join(repo.path, 'legacy.txt'), euckr('a\n안녕\n'));

    const [diff] = await svc.diffCommitToWorking('HEAD', ['legacy.txt']);
    expect(diff?.hunks[0].lines.find(l => l.type === 'add')?.content).toBe('안녕');
    expect(diff?.content?.newText).toBe('a\n안녕\n');
  });

  it('keeps the UTF-8 behaviour when no fallback is set', async () => {
    const hash = commitBytes('edit', 'legacy.txt', euckr('a\n안녕\n'));
    const [diff] = await svc.showCommitDiff(hash, 'legacy.txt');
    expect(diff.hunks[0].lines.find(l => l.type === 'add')?.content).toContain('�');
  });

  it('reverses a change to a non-UTF-8 file byte-exact', async () => {
    const hash = commitBytes('edit', 'legacy.txt', euckr('a\n안녕\n'));
    await svc.reverseCommitChanges(hash, 'legacy.txt');
    expect(readFileSync(join(repo.path, 'legacy.txt')).equals(euckr('a\n한글\n'))).toBe(true);
  });

  it('exports a patch whose bytes apply cleanly', async () => {
    const hash = commitBytes('edit', 'legacy.txt', euckr('a\n안녕\n'));
    const patch = Buffer.from(await svc.formatPatch(hash), 'latin1');
    expect(patch.includes(euckr('+안녕'))).toBe(true);
    runGit(repo.path, ['reset', '--hard', 'HEAD~1']);
    writeFileSync(join(repo.path, 'x.patch'), patch);
    runGit(repo.path, ['apply', 'x.patch']);
    expect(readFileSync(join(repo.path, 'legacy.txt')).equals(euckr('a\n안녕\n'))).toBe(true);
  });
});

describe('GitService integration — commit text under user encoding config', () => {
  let repo: TempRepo;
  beforeEach(() => { repo = createTempRepo(); });
  afterEach(() => repo.cleanup());

  it.each(['i18n.logOutputEncoding', 'i18n.commitEncoding'])('reads messages as UTF-8 under %s=euc-kr', async (key) => {
    runGit(repo.path, ['commit', '--allow-empty', '-m', '한글 메시지']);
    runGit(repo.path, ['config', key, 'euc-kr']);
    const [commit] = await new GitService(repo.path).log();
    expect(commit.subject).toBe('한글 메시지');
  });
});
