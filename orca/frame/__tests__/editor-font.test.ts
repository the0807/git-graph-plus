// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { followEditorFont, type EditorFont, type EditorFontSource } from '../editor-font';

const font = (fontSize: number, cssFontFamily = 'Menlo, monospace'): EditorFont => ({ fontSize, cssFontFamily });
const shown = () => ['family', 'size'].map(name => document.documentElement.style.getPropertyValue(`--vscode-editor-font-${name}`));

function orcaWith(read: () => Promise<EditorFont>) {
  let changed: (font: EditorFont) => void = () => {};
  const orca: EditorFontSource = { host: { call: read }, on: (_event, handler) => { changed = handler; } };
  return { orca, change: (next: EditorFont) => changed(next) };
}

afterEach(() => {
  document.documentElement.removeAttribute('style');
  vi.restoreAllMocks();
});

describe('followEditorFont', () => {
  it("takes the font of Orca's editor, and each change of it", async () => {
    const { orca, change } = orcaWith(async () => font(15));
    await followEditorFont(orca);
    expect(shown()).toEqual(['Menlo, monospace', '15px']);
    change(font(18, 'Fira Code'));
    expect(shown()).toEqual(['Fira Code', '18px']);
  });

  it('keeps a change that came before the first answer', async () => {
    let answer: (font: EditorFont) => void = () => {};
    const { orca, change } = orcaWith(() => new Promise(resolve => { answer = resolve; }));
    const following = followEditorFont(orca);
    change(font(18));
    answer(font(13));
    await following;
    expect(shown()[1]).toBe('18px');
  });

  it("leaves the page's own font when Orca can't tell", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { orca } = orcaWith(async () => { throw new Error('unavailable'); });
    await followEditorFont(orca);
    expect(shown()).toEqual(['', '']);
    expect(warn).toHaveBeenCalledOnce();
  });
});
