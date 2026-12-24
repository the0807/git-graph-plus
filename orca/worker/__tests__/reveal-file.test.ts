import { EventEmitter } from 'events';
import { describe, it, expect, vi } from 'vitest';

const spawn = vi.hoisted(() => vi.fn());
vi.mock('child_process', () => ({ spawn }));

import { revealCommand, revealFile } from '../reveal-file';

describe('revealCommand', () => {
  it('names the path the way each file manager takes it', () => {
    expect(revealCommand('darwin', '/a b/c.txt')).toEqual({ command: 'open', args: ['-R', '/a b/c.txt'] });
    expect(revealCommand('win32', 'C:/a b/c.txt')).toEqual({ command: 'explorer.exe', args: ['/select,"C:\\a b\\c.txt"'], verbatim: true });
    expect(revealCommand('linux', '/a b/c.txt')).toEqual({ command: 'xdg-open', args: ['/a b'] });
  });
});

describe('revealFile', () => {
  it('is done once the file manager started, and fails only when it cannot', async () => {
    const start = (event: string, ...args: unknown[]) => {
      const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
      spawn.mockReturnValueOnce(child);
      const done = revealFile('/a/b.txt');
      child.emit(event, ...args);
      return { child, done };
    };
    const { child, done } = start('spawn');
    await done;
    expect(child.unref).toHaveBeenCalled();
    await expect(start('error', new Error('ENOENT')).done).rejects.toThrow('ENOENT');
  });
});
