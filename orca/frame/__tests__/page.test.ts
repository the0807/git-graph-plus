// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, stylePage, theme } from '../page';

let primary: number[];

beforeEach(() => {
  primary = [0, 0, 0];
  const context = { fillRect() {}, getImageData: () => ({ data: Uint8ClampedArray.from([...primary, 255]) }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.className = '';
  document.body.className = '';
  document.head.replaceChildren();
});

describe('the page of a tab or panel', () => {
  it("gives the body VS Code's theme class, following Orca's", () => {
    applyTheme();
    expect([theme(), document.body.className]).toEqual(['dark', 'vscode-dark']);
    document.documentElement.classList.add('light');
    applyTheme();
    expect([theme(), document.body.className]).toEqual(['light', 'vscode-light']);
  });

  it('uses the primary color as an accent only when it has a hue', () => {
    const accent = () => { applyTheme(); return document.documentElement.hasAttribute('data-gg-accent'); };
    primary = [120, 120, 120];
    expect(accent()).toBe(false);
    primary = [40, 90, 220];
    expect(accent()).toBe(true);
  });

  it("puts its styles before the app's own, and names the language", () => {
    const own = document.head.appendChild(document.createElement('style'));
    stylePage('ko');
    expect(document.head.firstElementChild).not.toBe(own);
    expect(document.head.firstElementChild!.textContent).toContain('--vscode-');
    expect(document.documentElement.lang).toBe('ko');
  });
});
