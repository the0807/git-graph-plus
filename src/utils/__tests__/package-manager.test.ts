import { delimiter, join } from 'path';
import { describe, expect, it } from 'vitest';
import { installCommand } from '../package-manager';

const PACKAGES = { brew: 'gh', winget: '--id GitHub.cli --source winget', scoop: 'gh' };
const command = (platform: NodeJS.Platform, dirs: string[], files: string[]) =>
  installCommand(PACKAGES, { platform, pathVar: dirs.join(delimiter), has: path => files.includes(path) });

describe('installCommand', () => {
  it('uses the package manager found here', () => {
    const brew = join('/opt/homebrew/bin', 'brew');
    expect(command('darwin', ['/opt/homebrew/bin'], [brew])).toBe('brew install gh');
    expect(command('linux', ['/usr/bin'], [brew])).toBe(`${brew} install gh`);
    expect(command('win32', ['W', 'S'], [join('W', 'winget.exe'), join('S', 'scoop.cmd')])).toBe('winget install --id GitHub.cli --source winget');
    expect(command('win32', ['S'], [join('S', 'scoop.ps1')])).toBe('scoop install gh');
    expect(command('linux', ['/usr/bin'], [])).toBeNull();
  });
});
