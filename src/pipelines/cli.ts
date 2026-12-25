import { spawn } from 'child_process';
import type { IncomingHttpHeaders } from 'http';
import { homedir } from 'os';
import { join } from 'path';
import { bufferStream } from '../utils/buffer-stream';
import { BREW_DIRS, installCommand } from '../utils/package-manager';
import { ForgeError, statusError } from './http';
import type { CliName, PipelineForge, Send } from './types';

// The forges' own programs, whose login we use when the user has one.

export const FORGE_CLI: Readonly<Record<PipelineForge, CliName>> = { github: 'gh', gitlab: 'glab' };

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

const TIMEOUT_MS = 30_000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

const GH_SERVER_TOKENS = ['GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'];
const GITLAB_TOKENS = ['GITLAB_TOKEN', 'GITLAB_ACCESS_TOKEN', 'OAUTH_TOKEN'];

/** The host an environment variable names, which may be a whole URL. */
const hostIn = (value: string | undefined) => value?.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');

/** The environment for asking about `host`. A token in it says no host of its
 *  own, and gh would give it to any server a repository's remote names. */
export function cliEnv(env: NodeJS.ProcessEnv, host: string | undefined): NodeJS.ProcessEnv {
  const kept = { ...env };
  const wanted = host?.toLowerCase();
  if (wanted !== hostIn(env.GH_HOST)) for (const name of GH_SERVER_TOKENS) delete kept[name];
  if (wanted !== (hostIn(env.GITLAB_HOST ?? env.GL_HOST) || 'gitlab.com')) for (const name of GITLAB_TOKENS) delete kept[name];
  return kept;
}

function run(program: string, args: string[]): Promise<CliResult | 'missing'> {
  return new Promise((resolve, reject) => {
    const proc = spawn(program, args, {
      // Not the repository: Windows looks for a program in the current folder too.
      cwd: homedir(),
      env: { ...cliEnv(process.env, args[args.indexOf('--hostname') + 1]), GH_PROMPT_DISABLED: '1', NO_COLOR: '1', GLAB_CHECK_UPDATE: 'false', GH_NO_UPDATE_NOTIFIER: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: TIMEOUT_MS,
      windowsHide: true,
    });
    const output = Promise.all([bufferStream(proc.stdout, MAX_OUTPUT_BYTES), bufferStream(proc.stderr, MAX_OUTPUT_BYTES)]);
    output.catch(err => { proc.kill(); reject(err); });
    proc.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') resolve('missing');
      else reject(err);
    });
    proc.on('close', code => {
      output.then(([stdout, stderr]) => resolve({ code: code ?? 1, stdout: stdout.toString('utf8'), stderr: stderr.toString('utf8') }), reject);
    });
  });
}

/** Run `gh` or `glab`, also from Homebrew's folders, which PATH lacks in an
 *  editor started from the Dock. */
export async function runCli(name: CliName, args: string[], extraDirs = process.platform === 'win32' ? [] : BREW_DIRS): Promise<CliResult | 'missing'> {
  for (const program of [name, ...extraDirs.map(dir => join(dir, name))]) {
    const result = await run(program, args);
    if (result !== 'missing') return result;
  }
  return 'missing';
}

const PACKAGES = {
  gh: { brew: 'gh', winget: '--id GitHub.cli --source winget', scoop: 'gh' },
  glab: { brew: 'glab', winget: 'glab.glab', scoop: 'glab' },
} as const;

export const cliInstallCommand = (name: CliName): string | null => installCommand(PACKAGES[name]);

export const CLI_DOWNLOAD_URLS: Readonly<Record<CliName, string>> = {
  gh: 'https://cli.github.com',
  glab: 'https://gitlab.com/gitlab-org/cli#installation',
};

export const cliLoginCommand = (name: CliName, host: string): string => `${name} auth login --hostname ${host}`;

/** glab's `--include` output: the status and headers, a blank line, the body. */
function parseIncluded(output: string): { status: number; headers: IncomingHttpHeaders; body: string } | null {
  const end = /\r?\n\r?\n/.exec(output);
  const status = /^HTTP\/\S+ (\d{3})/.exec(output)?.[1];
  if (!end || !status) return null;
  const headers = Object.fromEntries(output.slice(0, end.index).split(/\r?\n/).slice(1).map(line => {
    const colon = line.indexOf(':');
    return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
  }));
  return { status: Number(status), headers, body: output.slice(end.index + end[0].length) };
}

/** Requests that glab sends with its own login, which it also renews: a token
 *  taken out of it would run out after two hours. */
export function glabSend(host: string, cli: (name: CliName, args: string[]) => Promise<CliResult | 'missing'> = runCli): Send {
  return async ({ method, path, body }) => {
    const fields = Object.entries(body ?? {}).flatMap(([name, value]) => ['--raw-field', `${name}=${value}`]);
    const result = await cli('glab', ['api', '--hostname', host, '--include', '--method', method, path.replace(/^\//, ''), ...fields]);
    if (result === 'missing') throw new ForgeError('unauthorized', 'glab is gone');
    const answer = parseIncluded(result.stdout);
    if (!answer) throw new ForgeError('offline', `No answer (${host})`);
    if (answer.status >= 400) throw statusError(answer.status, answer.headers, host);
    return answer.body;
  };
}
