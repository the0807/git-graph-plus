import { describe, expect, it } from 'vitest';
import { ConnectionLostError } from '../../ssh/remote-shell';
import { FolderNotOnServerError } from '../../ssh/servers';
import { NoGitOnServerError } from '../../ssh/shell-repo-host';
import { wslProblem } from '../../wsl/wsl-error';

const said = (stdout: string, stderr = '') => new ConnectionLostError(stderr, false, false, stdout);

describe('wslProblem', () => {
  it.each([
    ['wslNotFound', new ConnectionLostError('', false, true)],
    ['distroNotFound', said('배포판이 없습니다.\r\nError code: Wsl/Service/WSL_E_DISTRO_NOT_FOUND\r\n')],
    ['distroNotFound', said('There is no distribution with the supplied name.\r\n')],
    ['noGitInDistro', new NoGitOnServerError()],
    ['folderNotInDistro', new FolderNotOnServerError('/srv')],
  ])('is %s', (key, err) => expect(wslProblem(err).key).toBe(key));

  it('passes on what was said about anything else', () => {
    expect(wslProblem(said('Error code: Wsl/0x80070422\r\n'))).toEqual({ key: 'wslFailed', detail: 'Error code: Wsl/0x80070422' });
    expect(wslProblem(said('out', 'err'))).toEqual({ key: 'wslFailed', detail: 'err out' });
    expect(wslProblem(new Error('odd'))).toEqual({ key: 'wslFailed', detail: 'odd' });
  });
});
