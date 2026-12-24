import { ConnectionLostError } from '../ssh/remote-shell';
import { FolderNotOnServerError } from '../ssh/servers';
import { NoGitOnServerError } from '../ssh/shell-repo-host';

export type WslProblem = 'wslNotFound' | 'distroNotFound' | 'noGitInDistro' | 'folderNotInDistro' | 'wslFailed';

/** The code is in the message in every language, but older versions have none. */
const NO_DISTRO = /WSL_E_DISTRO_NOT_FOUND|There is no distribution with the supplied name/i;

/** `wsl.exe` writes its own errors to stdout. */
export const saidByWsl = ({ stderr, stdout }: ConnectionLostError): string => [stderr, stdout].map(said => said.trim()).filter(Boolean).join(' ');

/** Why a distribution can't be used, and what was said about it. */
export function wslProblem(err: unknown): { key: WslProblem; detail: string } {
  if (err instanceof ConnectionLostError) {
    const detail = saidByWsl(err);
    if (err.notFound) return { key: 'wslNotFound', detail };
    return { key: NO_DISTRO.test(detail) ? 'distroNotFound' : 'wslFailed', detail };
  }
  const detail = err instanceof Error ? err.message : String(err);
  if (err instanceof NoGitOnServerError) return { key: 'noGitInDistro', detail };
  if (err instanceof FolderNotOnServerError) return { key: 'folderNotInDistro', detail };
  return { key: 'wslFailed', detail };
}
