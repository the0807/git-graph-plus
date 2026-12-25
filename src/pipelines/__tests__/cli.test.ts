import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { delimiter, join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cliEnv, cliLoginCommand, glabSend, runCli } from '../cli';

describe('runCli', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ggp-cli-')); });
  afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

  // Windows runs only an .exe without a shell, which a test can't write.
  it.skipIf(process.platform === 'win32')('gives what the program printed and how it ended', async () => {
    writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho "$1"\necho bad >&2\nexit 3\n');
    chmodSync(join(dir, 'gh'), 0o755);
    vi.stubEnv('PATH', `${dir}${delimiter}/bin${delimiter}/usr/bin`);
    expect(await runCli('gh', ['hi there'])).toEqual({ code: 3, stdout: 'hi there\n', stderr: 'bad\n' });
  });

  it('keeps tokens of the environment from a host they are not for', () => {
    const env = { PATH: 'p', GH_TOKEN: 'a', GH_ENTERPRISE_TOKEN: 'b', GITHUB_ENTERPRISE_TOKEN: 'c', GITLAB_TOKEN: 'd', GITLAB_ACCESS_TOKEN: 'e', OAUTH_TOKEN: 'f' };
    const kept = (host: string, change: NodeJS.ProcessEnv = {}) => Object.keys(cliEnv({ ...env, ...change }, host)).filter(key => /TOKEN/.test(key));
    expect(kept('github.com')).toEqual(['GH_TOKEN']);
    expect(kept('corp.ghe.com')).toEqual(['GH_TOKEN']);
    expect(kept('evil.example')).toEqual(['GH_TOKEN']);
    expect(kept('git.corp', { GH_HOST: 'Git.corp' })).toEqual(['GH_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']);
    const gitlab = ['GH_TOKEN', 'GITLAB_TOKEN', 'GITLAB_ACCESS_TOKEN', 'OAUTH_TOKEN'];
    expect(kept('gitlab.com')).toEqual(gitlab);
    expect(kept('gitlab.com', { GITLAB_HOST: 'gitlab.corp' })).toEqual(['GH_TOKEN']);
    expect(kept('gitlab.corp:8443', { GITLAB_HOST: 'https://gitlab.corp:8443/' })).toEqual(gitlab);
    expect(kept('gitlab.corp', { GL_HOST: 'gitlab.corp' })).toEqual(gitlab);
    expect(cliEnv(env, 'evil.example').PATH).toBe('p');
  });

  it('says when it is not installed', async () => {
    vi.stubEnv('PATH', dir);
    expect(await runCli('glab', ['--version'], [])).toBe('missing');
  });
});

describe('glabSend', () => {
  const head = (status: string, body: string) => `HTTP/2.0 ${status}\r\nRatelimit-Reset: 5\r\nX: y\r\n\r\n${body}`;

  it('passes a request on and gives the body without the headers', async () => {
    const run = vi.fn(async () => ({ code: 0, stdout: head('200 OK', 'a\r\n\r\nb'), stderr: '' }));
    const send = glabSend('gitlab.com', run);
    expect(await send({ method: 'GET', path: '/projects/a%2Fb/jobs/1/trace' })).toBe('a\r\n\r\nb');
    await send({ method: 'POST', path: '/projects/a%2Fb/pipeline', body: { ref: '@main' } });
    expect(run.mock.calls).toEqual([
      ['glab', ['api', '--hostname', 'gitlab.com', '--include', '--method', 'GET', 'projects/a%2Fb/jobs/1/trace']],
      ['glab', ['api', '--hostname', 'gitlab.com', '--include', '--method', 'POST', 'projects/a%2Fb/pipeline', '--raw-field', 'ref=@main']],
    ]);
  });

  it('turns a refused request into its kind', async () => {
    for (const [status, kind] of [['401 Unauthorized', 'unauthorized'], ['403 Forbidden', 'forbidden'], ['404 Not Found', 'not-found'], ['429 Too Many Requests', 'rate-limited']]) {
      const send = glabSend('gitlab.com', async () => ({ code: 1, stdout: head(status, '{}'), stderr: 'glab: no' }));
      await expect(send({ method: 'GET', path: '/x' })).rejects.toMatchObject({ kind });
    }
    await expect(glabSend('h', async () => ({ code: 1, stdout: '', stderr: 'dial tcp: no route' }))({ method: 'GET', path: '/x' })).rejects.toMatchObject({ kind: 'offline' });
  });
});

describe('cliLoginCommand', () => {
  it('names the host', () => {
    expect(cliLoginCommand('glab', 'gitlab.example.com')).toBe('glab auth login --hostname gitlab.example.com');
  });
});
