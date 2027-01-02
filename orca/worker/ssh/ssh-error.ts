import { ConnectionLostError, RemoteTimeoutError } from './remote-shell';
import { FolderNotOnServerError } from './servers';
import { NoGitOnServerError, UnsupportedServerError } from './shell-repo-host';

export type SshProblem =
  | 'sshNotFound' | 'hostKeyUnknown' | 'hostKeyChanged' | 'loginRefused' | 'unreachable'
  | 'noGitOnServer' | 'serverNotSupported' | 'folderNotOnServer' | 'connectionFailed';

/** By what `ssh` says, which it says in English only. A changed host key is
 *  also said to have failed verification, so it comes first. A paired server's
 *  command can be another program: only ssh names the ways to log in, as in
 *  `Permission denied (publickey).` */
const SAID: [RegExp, SshProblem][] = [
  [/HOST IDENTIFICATION HAS CHANGED/, 'hostKeyChanged'],
  [/Host key verification failed|host key is known/i, 'hostKeyUnknown'],
  [/Permission denied \(|Too many authentication failures/i, 'loginRefused'],
  [/timed out|refused|Could not resolve|No route to host|unreachable|Connection (closed|reset)/i, 'unreachable'],
];

/** Why a server can't be used, and what was said about it. */
export function sshProblem(err: unknown): { key: SshProblem; detail: string } {
  if (err instanceof ConnectionLostError) {
    const { stderr } = err;
    const key = err.notFound ? 'sshNotFound' : SAID.find(([said]) => said.test(stderr))?.[1] ?? 'connectionFailed';
    // A server that ends the session itself can say why on stdout, next to a
    // warning of ssh's.
    return { key, detail: err.said('\n') };
  }
  const detail = err instanceof Error ? err.message : String(err);
  if (err instanceof RemoteTimeoutError) return { key: 'unreachable', detail };
  if (err instanceof NoGitOnServerError) return { key: 'noGitOnServer', detail };
  if (err instanceof UnsupportedServerError) return { key: 'serverNotSupported', detail };
  if (err instanceof FolderNotOnServerError) return { key: 'folderNotOnServer', detail };
  return { key: 'connectionFailed', detail };
}
