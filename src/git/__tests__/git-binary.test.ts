import { describe, it, expect, afterEach, vi } from 'vitest';
import { execFile } from 'child_process';
import { getGitBinaryPath, setGitBinaryPath, isGitAvailable, parseGitVersion, gitVersionAtLeast, getGitVersion } from '../git-binary';

// Pass-through spy, so a test can count how often git is spawned.
vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>();
  return { ...actual, execFile: vi.fn(actual.execFile) };
});

describe('git-binary', () => {
  afterEach(() => setGitBinaryPath('git')); // reset shared module state

  it("defaults to 'git'", () => {
    expect(getGitBinaryPath()).toBe('git');
  });

  it('stores an explicit path', () => {
    setGitBinaryPath('/usr/local/bin/git');
    expect(getGitBinaryPath()).toBe('/usr/local/bin/git');
  });

  it('keeps a Windows-style path verbatim', () => {
    setGitBinaryPath('D:/app/msys64/mingw64/bin/git.exe');
    expect(getGitBinaryPath()).toBe('D:/app/msys64/mingw64/bin/git.exe');
  });

  it.each([undefined, null, '', '   '])('resets to "git" for %p', (value) => {
    setGitBinaryPath('/custom/git');
    setGitBinaryPath(value as string | undefined | null);
    expect(getGitBinaryPath()).toBe('git');
  });

  it('isGitAvailable is true for the git on PATH', async () => {
    expect(await isGitAvailable()).toBe(true);
  });

  it('isGitAvailable is false when the configured path does not exist', async () => {
    setGitBinaryPath('/definitely/not/here/git');
    expect(await isGitAvailable()).toBe(false);
  });
});

describe('git version', () => {
  afterEach(() => setGitBinaryPath('git'));

  it('parses plain, Apple and Windows version strings', () => {
    expect(parseGitVersion('git version 2.37.2')).toEqual([2, 37, 2]);
    expect(parseGitVersion('git version 2.50.1 (Apple Git-155)\n')).toEqual([2, 50, 1]);
    expect(parseGitVersion('git version 2.45.0.windows.1')).toEqual([2, 45, 0]);
    expect(parseGitVersion('git version 2.40')).toEqual([2, 40, 0]);
    expect(parseGitVersion('not git')).toBeNull();
  });

  it('compares versions component by component', () => {
    const min: [number, number, number] = [2, 37, 2];
    expect(gitVersionAtLeast([2, 37, 2], min)).toBe(true);
    expect(gitVersionAtLeast([2, 37, 1], min)).toBe(false);
    expect(gitVersionAtLeast([2, 36, 9], min)).toBe(false);
    expect(gitVersionAtLeast([2, 38, 0], min)).toBe(true);
    expect(gitVersionAtLeast([3, 0, 0], min)).toBe(true);
    expect(gitVersionAtLeast([1, 99, 99], min)).toBe(false);
  });

  it('reads the installed git version', async () => {
    const v = await getGitVersion();
    expect(v).not.toBeNull();
    expect(v![0]).toBeGreaterThanOrEqual(2);
  });

  it('reuses the run isGitAvailable made instead of spawning git again', async () => {
    setGitBinaryPath('/nonexistent/spawn-count/git'); // a path no earlier test cached
    vi.mocked(execFile).mockClear();
    expect(await isGitAvailable()).toBe(false);
    expect(await getGitVersion()).toBeNull();
    expect(vi.mocked(execFile)).toHaveBeenCalledTimes(1);
  });

  it('is null when git cannot be run', async () => {
    setGitBinaryPath('/nonexistent/git-binary-for-test');
    expect(await getGitVersion()).toBeNull();
  });
});
