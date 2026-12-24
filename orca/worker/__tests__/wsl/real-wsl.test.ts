import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RepoHost } from '../../../../src/git/repo-host';
import type { ServerConnection } from '../../ssh/connections';
import { connectHost } from '../../vscode';
import { wslProblem } from '../../wsl/wsl-error';
import { connectDistro, wslCommand } from '../../wsl/wsl-hosts';
import { wslHost } from '../../wsl/wsl-path';

// With the real wsl.exe, which CI doesn't have: GGP_TEST_WSL=<distribution>.
const distro = process.env.GGP_TEST_WSL;

describe.skipIf(!distro)('a real WSL distribution', () => {
  const connect = (name: string) => connectDistro(wslHost(name), wslCommand(name.toLowerCase(), process.env));
  let connection: ServerConnection;
  let host: RepoHost;
  let dir: string;
  const git = (...args: string[]) => host.runGit(args, { cwd: dir, timeoutMs: 20_000, fallbackEncoding: null });

  beforeAll(async () => {
    connectHost({ language: 'en', root: '/', openSourceControl: async () => {}, log: () => {} });
    connection = await connect(distro!);
    ({ host } = connection);
    dir = `/tmp/ggp-wsl-${Date.now()}`;
    await host.makeDir(dir);
  }, 60_000);
  afterAll(async () => {
    if (!connection) return;
    // Only what this test made.
    await host.runGit(['-c', `alias.gone=!rm -rf '${dir}'`, 'gone'], { cwd: '/', timeoutMs: 20_000, fallbackEncoding: null });
    connection.dispose();
  });

  it('runs git in the distribution', async () => {
    await git('init', '-q', '-b', 'main');
    await git('-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', '첫 커밋 "a" $b');
    expect(await git('log', '--format=%s')).toContain('첫 커밋 "a" $b');
    expect(await host.exists(`${dir}/.git/HEAD`)).toBe(true);
  });

  it('writes and reads its files', async () => {
    const file = `${dir}/한글 a:b.txt`;
    await host.writeFile(file, '줄 1\n줄 2\n');
    expect((await host.readFile(file)).toString()).toBe('줄 1\n줄 2\n');
  });

  it('says that there is no such distribution', async () => {
    const failure = await connect('ggp-none').then(() => null, (err: unknown) => err);
    expect(wslProblem(failure).key).toBe('distroNotFound');
  }, 60_000);
});
