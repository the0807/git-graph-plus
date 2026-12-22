import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeExtension { id: string; packageJSON: unknown }
const H = vi.hoisted(() => ({ executeCommand: vi.fn(async (..._args: unknown[]) => undefined), all: [] as FakeExtension[] }));
vi.mock('vscode', () => ({
  commands: { executeCommand: H.executeCommand },
  extensions: { get all() { return H.all; }, getExtension: (id: string) => H.all.find(e => e.id === id) },
}));

import type { Uri } from 'vscode';
import { openPreview, previewableExtensions } from '../file-previews';

const MARKDOWN = { id: 'vscode.markdown-language-features', packageJSON: { contributes: { customEditors: [
  { viewType: 'vscode.markdown.preview.editor', displayName: 'Markdown Preview', priority: 'option', selector: [{ filenamePattern: '*.ron' }] },
] } } };
const viewer = (viewType: string, priority: unknown, filenamePattern: string) =>
  ({ id: `x.${viewType}`, packageJSON: { contributes: { customEditors: [{ viewType, displayName: 'X', priority, selector: [{ filenamePattern }] }] } } });
const uri = (path: string) => ({ path }) as Uri;

beforeEach(() => { vi.clearAllMocks(); H.all = [MARKDOWN]; });

describe('previewableExtensions', () => {
  it('has Markdown', () => {
    expect(previewableExtensions()).toEqual(expect.arrayContaining(['md', 'markdown']));
    // A Rust data file is no document, though VS Code lists it with Markdown's.
    expect(previewableExtensions()).not.toContain('ron');
  });

  it("adds a viewer files don't open in by default", () => {
    H.all = [viewer('a.preview', 'option', '*.{Foo,bar}'), viewer('b.viewer', { textEditor: 'option' }, '*.baz')];
    expect(previewableExtensions()).toEqual(expect.arrayContaining(['foo', 'bar', 'baz']));
  });

  it('leaves out HTML, whatever extension shows it', () => {
    H.all = [viewer('a.preview', 'option', '*.{html,htm,foo}')];
    expect(previewableExtensions()).toEqual(['foo']);
  });

  it('leaves out what opens by default, an editor, a pattern for any file and a broken manifest', () => {
    H.all = [
      viewer('a.preview', 'default', '*.aa'), viewer('b.preview', undefined, '*.bb'), viewer('c.preview', { textEditor: 'builtin' }, '*.cc'),
      viewer('hexEditor.hexedit', 'option', '*.dd'), viewer('e.preview', 'option', '*'), viewer('f.preview', 'option', '**/x/*.ff'),
      { id: 'g', packageJSON: { contributes: { customEditors: 'x' } } }, { id: 'h', packageJSON: { contributes: { customEditors: [null, {}] } } }, { id: 'i', packageJSON: undefined },
    ];
    expect(previewableExtensions()).toEqual([]);
  });
});

describe('openPreview', () => {
  it('opens each kind of file in its own preview, whatever the case of its name', async () => {
    H.all = [MARKDOWN, viewer('a.preview', 'option', '*.foo')];
    for (const path of ['/r/README.MD', '/r/x.foo']) await openPreview(uri(path));
    expect(H.executeCommand.mock.calls).toEqual([
      ['markdown.showPreview', uri('/r/README.MD')],
      ['vscode.openWith', uri('/r/x.foo'), 'a.preview'],
    ]);
  });

  it('opens a file whose viewer is gone as usual', async () => {
    H.all = [];
    await openPreview(uri('/r/a.foo'));
    expect(H.executeCommand.mock.calls).toEqual([['vscode.open', uri('/r/a.foo'), { preview: false }]]);
  });
});
