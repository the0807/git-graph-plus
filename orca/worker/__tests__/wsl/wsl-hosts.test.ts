import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initRepo } from '../../../../src/git/__tests__/integration/helpers';
import { shellQuote } from '../../ssh/quote';
import { ConnectionLostError } from '../../ssh/remote-shell';
import { text } from '../../strings';
import { connectHost } from '../../vscode';
import { connectDistro, wslCommand, WslHosts } from '../../wsl/wsl-hosts';
import { localSh } from '../ssh/test-shell';

const sh = process.platform === 'win32' ? null : localSh();

describe('wslCommand', () => {
  it('runs a plain shell in the distribution, by the full path of wsl.exe', () => {
    expect(wslCommand('ubuntu', { SystemRoot: 'D:\\Win' })).toEqual({
      command: 'D:\\Win\\System32\\wsl.exe', args: ['-d', 'ubuntu', '--exec', 'sh'], env: { SystemRoot: 'D:\\Win', WSL_UTF8: '1' },
    });
    expect(wslCommand('ubuntu', {}).command).toBe('C:\\Windows\\System32\\wsl.exe');
  });
});

describe.skipIf(!sh)('WslHosts', () => {
  let dir: string;
  let hosts: WslHosts;
  let connected: string[];
  beforeEach(() => {
    connectHost({ language: 'en', root: '/', openSourceControl: async () => {}, log: () => {} });
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'ggp-wsl-')));
    connected = [];
    hosts = new WslHosts(async id => {
      connected.push(id);
      if (id === 'wsl:gone') throw new ConnectionLostError('', false, false, 'WSL_E_DISTRO_NOT_FOUND');
      return connectDistro(id, { command: sh!, args: [], env: process.env });
    });
  });
  afterEach(() => {
    hosts.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps one connection for each distribution', async () => {
    const [a, again, b] = await Promise.all([hosts.host('wsl:a'), hosts.host('wsl:a'), hosts.host('wsl:b')]);
    expect(a).toBe(again);
    expect([a.id, b.id]).toEqual(['wsl:a', 'wsl:b']);
    expect(connected).toEqual(['wsl:a', 'wsl:b']);
  });

  it('goes on with one when another fails', async () => {
    await expect(hosts.host('wsl:gone')).rejects.toThrow(ConnectionLostError);
    expect(await (await hosts.host('wsl:a')).exists(dir)).toBe(true);
  });

  it('says in its own words that WSL could not be reached, for files and git', async () => {
    const starts = join(dir, 'starts');
    // Answers once, then as wsl.exe does for a distribution that is gone.
    const script = `if [ -e ${shellQuote(starts)} ]; then echo 'Wsl/0x1'; exit 1; fi; : > ${shellQuote(starts)}; exec ${sh}`;
    const { host, dispose } = await connectDistro('wsl:a', { command: sh!, args: ['-c', script], env: process.env });
    await host.runGit(['-c', 'alias.die=!kill -9 $(ps -o ppid= -p $PPID)', 'die'], { cwd: dir, timeoutMs: 20_000, fallbackEncoding: null }).catch(() => {});
    const message = `${text('wslNotConnected', 'en')} Wsl/0x1`;
    const failure = await host.exists(dir).catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(ConnectionLostError);
    expect(failure).toMatchObject({ message });
    await expect(host.readFile(dir)).rejects.toThrow(message);
    await expect(host.runGit(['status'], { cwd: dir, timeoutMs: 20_000, fallbackEncoding: null })).rejects.toThrow(message);
    dispose();
  });

  it('never runs a command again that WSL ended under', async () => {
    initRepo(dir);
    const host = await hosts.host('wsl:a');
    const count = join(dir, 'count');
    const git = (args: string[]) => host.runGit(args, { cwd: dir, timeoutMs: 20_000, fallbackEncoding: null });
    // The alias ends the shell that waits for it, as `wsl --shutdown` does.
    const shutdown = `!echo x >> ${shellQuote(count)}; kill -9 $(ps -o ppid= -p $PPID)`;
    await expect(git(['-c', `alias.die=${shutdown}`, 'die'])).rejects.toThrow(text('wslConnectionLost', 'en'));
    expect(readFileSync(count, 'utf8')).toBe('x\n');
    await expect(git(['rev-parse', '--git-dir'])).resolves.toBeDefined();
  });
});
