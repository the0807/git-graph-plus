import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { delimiter, join } from 'path';
import { gitFlowInstallPlan } from '../git-flow-installer';

/** The plan on a machine that has just `files` and looks in `dirs`. */
const plan = (platform: NodeJS.Platform, dirs: string[], files: string[]) =>
  gitFlowInstallPlan(platform, dirs.join(delimiter), path => files.includes(path));

describe('gitFlowInstallPlan', () => {
  it('uses Homebrew on macOS and Linux, by its full path when PATH lacks it', () => {
    const brew = join('/opt/homebrew/bin', 'brew');
    expect(plan('darwin', ['/usr/bin', '/opt/homebrew/bin'], [brew])).toEqual({ command: 'brew install git-flow-next' });
    expect(plan('darwin', ['/usr/bin'], [brew])).toEqual({ command: `${brew} install git-flow-next` });
    const linuxbrew = '/home/linuxbrew/.linuxbrew/bin';
    expect(plan('linux', [linuxbrew], [join(linuxbrew, 'brew')])).toEqual({ command: 'brew install git-flow-next' });
  });

  it('unlinks the old formula first: Homebrew refuses to install over it', () => {
    for (const old of ['git-flow', 'git-flow-avh']) {
      expect(plan('darwin', ['/usr/local/bin'], [join('/usr/local/bin', 'brew'), join('/usr/local', 'opt', old)])).toEqual({
        command: `brew unlink ${old} && brew install git-flow-next`,
        replaces: old,
      });
    }
  });

  it('uses winget on Windows, else Scoop', () => {
    const winget = join('W', 'winget.exe');
    const scoop = join('S', 'scoop.cmd');
    expect(plan('win32', ['W', 'S'], [scoop, winget])?.command).toBe('winget install --id GitTower.GitFlowNext --exact');
    expect(plan('win32', ['W', 'S'], [scoop])?.command).toBe('scoop install git-flow-next');
  });

  it('has no plan without a package manager it knows', () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      expect(plan(platform, ['/usr/bin'], []), platform).toBeNull();
    }
  });

  it('looks for the package manager and the old formula on the real disk', () => {
    const root = mkdtempSync(join(tmpdir(), 'flow-install-'));
    try {
      const [empty, bin] = [join(root, 'empty'), join(root, 'bin')];
      for (const dir of [empty, bin, join(root, 'opt', 'git-flow-avh')]) mkdirSync(dir, { recursive: true });
      for (const name of ['brew', 'winget.exe']) writeFileSync(join(bin, name), '');
      const path = [empty, bin].join(delimiter);
      expect(gitFlowInstallPlan('darwin', path)?.replaces).toBe('git-flow-avh');
      expect(gitFlowInstallPlan('win32', path)?.command).toContain('winget install');
      expect(gitFlowInstallPlan('win32', empty)).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
