import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { GitService } from '../../git-service';
import { NO_CONFIG, createTempRepo, runGit, type TempRepo } from './helpers';

// setExtraEnv is about this machine: a server never gets it, so its global
// config can't be replaced this way.
describe.skipIf(process.env.GGP_TEST_HOST === 'ssh')('GitService integration — user identity config', () => {
  let repo: TempRepo;
  let svc: GitService;
  let globalDir: string;

  beforeEach(() => {
    repo = createTempRepo();
    // Point the global scope at a throwaway file so global reads/writes are
    // deterministic and never touch the developer's own ~/.gitconfig.
    globalDir = mkdtempSync(join(tmpdir(), 'ggp-global-'));
    const globalConfig = join(globalDir, 'gitconfig');
    writeFileSync(globalConfig, '');
    svc = new GitService(repo.path);
    svc.setExtraEnv({ GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_SYSTEM: NO_CONFIG });
  });
  afterEach(() => {
    repo.cleanup();
    rmSync(globalDir, { recursive: true, force: true });
  });

  it("never reads the developer's own global config (vitest.config.mts sets GIT_CONFIG_GLOBAL)", async () => {
    const plain = new GitService(repo.path);
    expect((await plain.getUserDetails()).global).toEqual({ name: null, email: null });
  });

  it('reads local, global and effective identity', async () => {
    const d = await svc.getUserDetails();
    expect(d.local).toEqual({ name: 'Test User', email: 'test@example.com' });
    expect(d.global).toEqual({ name: null, email: null });
    expect(d.effective).toEqual({ name: 'Test User', email: 'test@example.com' });
  });

  it('effective falls back to global when local is unset', async () => {
    runGit(repo.path, ['config', '--local', '--unset-all', 'user.name']);
    await svc.setUserIdentity('global', 'Global Name', 'global@example.com');
    const d = await svc.getUserDetails();
    expect(d.local).toEqual({ name: null, email: 'test@example.com' });
    expect(d.global).toEqual({ name: 'Global Name', email: 'global@example.com' });
    expect(d.effective).toEqual({ name: 'Global Name', email: 'test@example.com' });
  });

  it('setUserIdentity writes trimmed values to the chosen scope only', async () => {
    await svc.setUserIdentity('local', '  Jane Doe ', ' jane@example.com ');
    const d = await svc.getUserDetails();
    expect(d.local).toEqual({ name: 'Jane Doe', email: 'jane@example.com' });
    expect(d.global).toEqual({ name: null, email: null });
  });

  it('setUserIdentity replaces a key that is set more than once', async () => {
    runGit(repo.path, ['config', '--local', '--add', 'user.name', 'Second']);
    await svc.setUserIdentity('local', 'Jane Doe', 'jane@example.com');
    expect(runGit(repo.path, ['config', '--local', '--get-all', 'user.name']).trim()).toBe('Jane Doe');
  });

  it('unsetUserIdentity removes both keys and tolerates already-unset keys', async () => {
    runGit(repo.path, ['config', '--local', '--unset-all', 'user.email']);
    await svc.unsetUserIdentity('local');
    const d = await svc.getUserDetails();
    expect(d.local).toEqual({ name: null, email: null });
    // Nothing set at all: still a no-op rather than an error.
    await expect(svc.unsetUserIdentity('global')).resolves.toBeUndefined();
  });

  it('rejects empty, flag-like and control-character values without writing', async () => {
    await expect(svc.setUserIdentity('local', '', 'a@b.c')).rejects.toThrow();
    await expect(svc.setUserIdentity('local', '   ', 'a@b.c')).rejects.toThrow();
    await expect(svc.setUserIdentity('local', '-x', 'a@b.c')).rejects.toThrow();
    await expect(svc.setUserIdentity('local', 'New Name', 'bad\nmail')).rejects.toThrow();
    // Email failed validation, so the name must not have been written either.
    const d = await svc.getUserDetails();
    expect(d.local.name).toBe('Test User');
  });
});
