import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';

/** A POSIX sh on this machine: on Windows, the one of Git for Windows. */
export function localSh(): string | null {
  if (process.platform !== 'win32') return '/bin/sh';
  const sh = join(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '..', '..', '..', 'bin', 'sh.exe');
  return existsSync(sh) ? sh : null;
}

/** The servers of server/start.mjs, when they are running. */
export const SSH_CONFIG = process.env.GGP_SSH_CONFIG;
export const SSH_SERVERS = SSH_CONFIG ? ['ggp-alpine', 'ggp-ubuntu'] : [];
