import { describe, expect, it } from 'vitest';
import { ConnectionLostError, RemoteTimeoutError } from '../../ssh/remote-shell';
import { sshProblem } from '../../ssh/ssh-error';
import { NoGitOnServerError, UnsupportedServerError } from '../../ssh/shell-repo-host';

describe('sshProblem', () => {
  it.each([
    ['No ED25519 host key is known for x and you have requested strict checking.\nHost key verification failed.', 'hostKeyUnknown'],
    ['@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @\nHost key verification failed.', 'hostKeyChanged'],
    ['dev@x: Permission denied (publickey).', 'loginRefused'],
    ['permission denied while trying to connect to the Docker daemon socket', 'connectionFailed'],
    ['Received disconnect: Too many authentication failures', 'loginRefused'],
    ['ssh: connect to host x port 22: Connection timed out', 'unreachable'],
    ['ssh: connect to host x port 22: Connection refused', 'unreachable'],
    ['ssh: Could not resolve hostname x: nodename nor servname', 'unreachable'],
    ['something else', 'connectionFailed'],
  ])('%s', (stderr, key) => {
    expect(sshProblem(new ConnectionLostError(stderr, false))).toEqual({ key, detail: stderr });
  });

  it('passes on what came on stdout, as from an account without a login shell', () => {
    const said = 'This account is currently not available.';
    expect(sshProblem(new ConnectionLostError('', false, false, `${said}\n`))).toEqual({ key: 'connectionFailed', detail: said });
    const warning = 'Warning: Permanently added \'web\' to the list of known hosts.';
    expect(sshProblem(new ConnectionLostError(`${warning}\r\n`, false, false, `${said}\n`)).detail).toBe(`${warning}\n${said}`);
  });

  it('knows what is not said by ssh', () => {
    expect(sshProblem(new ConnectionLostError('', false, true)).key).toBe('sshNotFound');
    expect(sshProblem(new RemoteTimeoutError('late')).key).toBe('unreachable');
    expect(sshProblem(new NoGitOnServerError()).key).toBe('noGitOnServer');
    expect(sshProblem(new UnsupportedServerError()).key).toBe('serverNotSupported');
    expect(sshProblem(new Error('x'))).toEqual({ key: 'connectionFailed', detail: 'x' });
  });
});
