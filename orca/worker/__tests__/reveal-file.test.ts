import { describe, it, expect } from 'vitest';
import { revealCommand } from '../reveal-file';

describe('revealCommand', () => {
  it('names the path the way each file manager takes it', () => {
    expect(revealCommand('darwin', '/a b/c.txt')).toEqual({ command: 'open', args: ['-R', '/a b/c.txt'] });
    expect(revealCommand('win32', 'C:/a b/c.txt')).toEqual({ command: 'explorer.exe', args: ['/select,"C:\\a b\\c.txt"'], verbatim: true });
    expect(revealCommand('linux', '/a b/c.txt')).toEqual({ command: 'xdg-open', args: ['/a b'] });
  });
});
