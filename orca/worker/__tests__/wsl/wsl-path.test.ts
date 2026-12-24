import { describe, expect, it } from 'vitest';
import { distroOf, parseWslPath, toWslUnc, wslHost } from '../../wsl/wsl-path';

describe('WSL paths', () => {
  it.each([
    ['\\\\wsl.localhost\\Ubuntu-24.04\\home\\me\\app', 'Ubuntu-24.04', '/home/me/app'],
    ['\\\\wsl$\\Debian\\srv', 'Debian', '/srv'],
    ['//WSL.localhost/Ubuntu/srv', 'Ubuntu', '/srv'],
    ['\\\\?\\UNC\\wsl.localhost\\Ubuntu\\srv', 'Ubuntu', '/srv'],
    ['\\\\wsl.localhost\\Ubuntu', 'Ubuntu', '/'],
    ['\\\\wsl.localhost\\Ubuntu\\a\uF03Ab', 'Ubuntu', '/a:b'],
  ])('reads %s', (unc, distro, path) => expect(parseWslPath(unc)).toEqual({ distro, path }));

  it.each(['C:\\wsl.localhost\\x', '\\\\server\\share', '/home/me'])('takes %s for no such path', path => expect(parseWslPath(path)).toBeNull());

  it('writes one for Explorer', () => expect(toWslUnc('ubuntu', '/a:b/c')).toBe('\\\\wsl.localhost\\ubuntu\\a\uF03Ab\\c'));

  it('names a host by its distro in any case', () => {
    expect(wslHost('Ubuntu')).toBe('wsl:ubuntu');
    expect(distroOf('wsl:ubuntu')).toBe('ubuntu');
    expect(distroOf('ssh:t1')).toBeNull();
  });
});
