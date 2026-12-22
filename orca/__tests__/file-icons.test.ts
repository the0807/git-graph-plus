import { resolve } from 'path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { resolveFileIcon, resolveFolderIcon } from '../../webview-ui/src/lib/utils/fileIcons';
import type { FileIconTheme } from '../../src/utils/theme-types';
import { fileIconFiller, type FileIconPack } from '../frame/file-icons';
import { createFileIconPack } from '../file-icons.mjs';

let pack: FileIconPack;
beforeAll(async () => { pack = await createFileIconPack(resolve(__dirname, '../../node_modules/material-icon-theme')) as FileIconPack; });

const message = (kind: 'light' | 'dark') => ({ type: 'setFileIconTheme' as const, payload: { theme: null, kind } });

async function filledTheme(): Promise<FileIconTheme> {
  const deliver = vi.fn();
  fileIconFiller(async () => pack, deliver)(message('dark'));
  await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce());
  return deliver.mock.calls[0][0].payload.theme;
}

describe('the file icons', () => {
  it('are images the tab needs no request for', async () => {
    const theme = await filledTheme();
    for (const icon of [resolveFileIcon(theme, 'src/a.ts', 'dark'), resolveFileIcon(theme, 'README.md', 'dark'), resolveFolderIcon(theme, 'src', true, 'dark')]) {
      expect(icon).toMatch(/^data:image\/svg\+xml,%3Csvg/);
    }
    expect(resolveFileIcon(theme, 'a.ts', 'dark')).not.toBe(resolveFileIcon(theme, 'a.md', 'dark'));
    expect(Object.values(theme.iconUris).every(uri => uri.length > 100)).toBe(true);
  });

  it('follow the light theme', async () => {
    const theme = await filledTheme();
    const [name] = Object.keys(theme.light!.fileNames!);
    expect(resolveFileIcon(theme, name, 'light')).toMatch(/^data:/);
    expect(resolveFileIcon(theme, name, 'light')).not.toBe(resolveFileIcon(theme, name, 'dark'));
  });
});

describe('fileIconFiller', () => {
  it('reads the icons once, and lets the newest theme win', async () => {
    let finish!: (pack: FileIconPack) => void;
    const load = vi.fn(() => new Promise<FileIconPack>(r => { finish = r; }));
    const deliver = vi.fn();
    const fill = fileIconFiller(load, deliver);
    fill(message('dark'));
    fill(message('light'));
    finish(pack);
    await vi.waitFor(() => expect(deliver).toHaveBeenCalled());
    fill(message('dark'));
    await vi.waitFor(() => expect(deliver).toHaveBeenCalledTimes(2));
    expect(deliver.mock.calls.map(([m]) => m.payload.kind)).toEqual(['light', 'dark']);
    expect(load).toHaveBeenCalledOnce();
  });

  it('leaves the plain icons when they cannot be read', async () => {
    const deliver = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fileIconFiller(async () => { throw new Error('missing'); }, deliver)(message('dark'));
    await vi.waitFor(() => expect(deliver).toHaveBeenCalledWith(message('dark')));
    vi.restoreAllMocks();
  });
});
