import { execFileSync } from 'child_process';
import { existsSync, readFileSync, rmSync } from 'fs';
import { join, posix } from 'path';
import { vi } from 'vitest';
import * as here from '../../../src/git/__tests__/integration/helpers';
import { shellQuote as q } from '../ssh/quote';
import { ShellPool, sshArgs } from '../ssh/shell-pool';
import type { OrcaCli } from '../orca-cli';
import type { ServerConnection } from '../ssh/connections';
import type { ServerOptions } from '../ssh/servers';
import { connectDistro } from '../wsl/wsl-hosts';
import { connectShellHost } from '../ssh/shell-repo-host';
import { localSh, SSH_CONFIG, SSH_SERVERS } from './ssh/test-shell';
import { makeTempDir } from '../../__tests__/temp-dir';

/** Where a test's repositories are: the test's own access to them, apart
 *  from the worker's. */
export interface Machine {
  join(...parts: string[]): string;
  /** A new empty folder. */
  makeRoot(): string;
  remove(path: string): Promise<void>;
  git(cwd: string, args: string[]): string;
  initRepo(path: string): void;
  commit(repo: string, message: string, files?: Record<string, string>): string;
  write(path: string, text: string): void;
  read(path: string): string;
  exists(path: string): boolean;
  hasFlow: boolean;
}

export interface Place {
  name: string;
  hostId: string;
  /** The host in the view file, when it isn't `hostId`. */
  viewHost?: string;
  machine: Machine;
  /** For `start` of the worker. */
  options: Omit<ServerOptions, 'nameOf'> & { cli: OrcaCli; connectWsl?: (hostId: string) => Promise<ServerConnection> };
}

const succeeds = (run: () => unknown) => { try { run(); return true; } catch { return false; } };

const thisMachine: Machine = {
  join,
  makeRoot: () => makeTempDir('ggp-orca-act-'),
  remove: path => vi.waitFor(() => rmSync(path, { recursive: true, force: true }), { timeout: 10_000, interval: 200 }),
  git: here.runGit,
  initRepo: here.initRepo,
  commit: here.commit,
  write: (path, text) => here.writeFile(path, '', text),
  read: path => readFileSync(path, 'utf8'),
  exists: existsSync,
  hasFlow: succeeds(() => execFileSync('git', ['flow', 'version'], { stdio: 'ignore' })),
};

function overSsh(alias: string): Machine {
  const sh = (script: string, input?: string) => execFileSync('ssh', ['-F', SSH_CONFIG!, ...sshArgs(alias)], {
    // The login shell may greet (ubuntu.Dockerfile): only what comes after counts.
    input: `echo BEGIN\n${script}\n`.concat(input ?? ''), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  }).replace(/^[^]*?BEGIN\n/, '');
  const git = (cwd: string, args: string[]) => sh(`cd ${q(cwd)} && GIT_CONFIG_GLOBAL=/dev/null exec git ${args.map(q).join(' ')}`);
  const write = (path: string, text: string) => { sh(`mkdir -p ${q(posix.dirname(path))} && printf %s ${q(text)} > ${q(path)}`); };
  return {
    join: posix.join,
    makeRoot: () => sh('mktemp -d').trim(),
    remove: async path => { sh(`rm -rf ${q(path)}`); },
    git, write,
    initRepo: path => {
      sh(`mkdir -p ${q(path)} && cd ${q(path)} && git init -q --initial-branch=main && git config user.name T && git config user.email t@example.com`);
    },
    commit: (repo, message, files) => {
      for (const [name, text] of Object.entries(files ?? {})) write(posix.join(repo, name), text);
      git(repo, ['add', '-A']);
      git(repo, ['commit', '-q', '--allow-empty', '-m', message]);
      return git(repo, ['rev-parse', 'HEAD']).trim();
    },
    read: path => sh(`cat ${q(path)}`),
    exists: path => succeeds(() => sh(`test -e ${q(path)}`)),
    hasFlow: false,
  };
}

const noCli = () => Promise.reject(new Error('The CLI is not needed'));
const cli: OrcaCli = { sshHosts: noCli, environments: noCli, worktrees: noCli, showWorktree: noCli };
const through = (command: string, args: string[]): Place['options'] => ({
  cli,
  connect: async id => {
    const pool = new ShellPool(command, args);
    return { host: await connectShellHost(id, pool), dispose: () => pool.dispose() };
  },
});

export const HOST_ID = 'ssh:t1';
const sh = process.platform === 'win32' ? null : localSh();

/** This machine. */
export const THIS_COMPUTER: Place[] = [{ name: 'this computer', hostId: 'local', machine: thisMachine, options: { cli } }];

/** This machine as if it were a server, and the test servers when they run
 *  (ssh/server/start.mjs). */
export const SERVERS: Place[] = [
  ...(sh ? [{ name: 'a server', hostId: HOST_ID, machine: thisMachine, options: through(sh, []) }] : []),
  ...SSH_SERVERS.map(alias => ({
    name: alias, hostId: HOST_ID, machine: overSsh(alias), options: through('ssh', ['-F', SSH_CONFIG!, ...sshArgs(alias)]),
  })),
];

/** This machine as if it were a WSL distribution. */
export const DISTROS: Place[] = sh ? [{
  name: 'a WSL distribution', hostId: 'runtime:wsl%3Aubuntu', viewHost: 'wsl:ubuntu', machine: thisMachine,
  options: { cli, connectWsl: (id: string) => connectDistro(id, { command: sh, args: [], env: process.env }) },
}] : [];
