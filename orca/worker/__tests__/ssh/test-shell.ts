import { execFileSync } from 'child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { expect, vi } from 'vitest';

/** A POSIX sh on this machine: on Windows, the one of Git for Windows. */
export function localSh(): string | null {
  if (process.platform !== 'win32') return '/bin/sh';
  const sh = join(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '..', '..', '..', 'bin', 'sh.exe');
  return existsSync(sh) ? sh : null;
}

/** The servers of server/start.mjs, when they are running. */
export const SSH_CONFIG = process.env.GGP_SSH_CONFIG;
export const SSH_SERVERS = SSH_CONFIG ? ['ggp-alpine', 'ggp-ubuntu'] : [];

const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** A program that goes on when its stdin closes. It needs no sh, which a
 *  Windows can lack. */
export function stayingProgram() {
  const dir = mkdtempSync(join(tmpdir(), 'ggp-stays-'));
  const [script, started] = [join(dir, 'stays.js'), join(dir, 'pid')];
  writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(started)}, String(process.pid)); setInterval(() => {}, 1000);`);
  const pid = () => (existsSync(started) ? Number(readFileSync(started, 'utf8')) : 0);
  return {
    command: `"${process.execPath}" "${script}"`,
    started: () => vi.waitFor(() => expect(pid() > 0 && isRunning(pid())).toBe(true), 10_000),
    ended: () => vi.waitFor(() => expect(isRunning(pid())).toBe(false), 5_000),
    remove: () => {
      if (pid() > 0 && isRunning(pid())) process.kill(pid());
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
export type StayingProgram = ReturnType<typeof stayingProgram>;
