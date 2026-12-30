import { afterEach, describe, expect, it, vi } from 'vitest';
import { badgeHeight, graphColumns, laneX, rowHeight } from '../graph-viewport';
import { followFontSize, rem, scaled, scaledRow, unscaled } from '../ui-scale.svelte';

const root = document.documentElement;
const editorFont = (size: number) => root.style.setProperty('--vscode-editor-font-size', `${size}px`);

let stop = () => {};
function follow(size: number | null, platform = 'MacIntel') {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  if (size !== null) editorFont(size);
  stop = followFontSize();
}

afterEach(() => {
  stop();
  root.removeAttribute('style');
  // Back to the size as drawn, for the tests that follow.
  followFontSize()();
  root.removeAttribute('style');
  vi.restoreAllMocks();
});

describe('the scale of the page', () => {
  it.each([['MacIntel', 12], ['Win32', 14], ['Linux x86_64', 14]])('is as drawn at the default font size of %s', (platform, size) => {
    follow(size, platform);
    expect(scaled(30)).toBe(30);
    expect(root.style.fontSize).toBe('10px');
  });

  it('is as drawn where the editor gives no font size', () => {
    follow(null);
    expect(root.style.fontSize).toBe('10px');
  });

  it('takes on a part of a larger font size, in text, rows and lanes alike', () => {
    follow(18);
    expect(root.style.fontSize).toBe('10.5px');
    expect(rowHeight()).toBe(32);
    expect(laneX(20)).toBeCloseTo(21 * 1.05);
    expect(graphColumns([], 800, 0).graphWidth).toBeCloseTo(31.5);
    expect(unscaled(scaled(7))).toBeCloseTo(7);
  });

  it('follows a new font size', async () => {
    follow(12);
    editorFont(24);
    await vi.waitFor(() => expect(root.style.fontSize).toBe('11px'));
    expect(rowHeight()).toBe(33);
  });

  it.each([[14, 1.0167], [16, 1.0333]])('at %s on a Mac is %s of what is drawn', (size, share) => {
    follow(size);
    expect(scaled(1)).toBeCloseTo(share, 4);
  });

  it.each([9, 12, 13, 14, 16, 20, 24, 40])('leaves as much of a row above a badge as below it, at %s', (size) => {
    follow(size);
    const around = rowHeight() - badgeHeight();
    expect(around % 2).toBe(0);
    expect(around).toBeGreaterThan(0);
    expect(Math.abs(badgeHeight() - scaled(20))).toBeLessThanOrEqual(1);
  });

  it('gives rows whole pixels, so that they meet', () => {
    follow(16);
    expect(scaledRow(35)).toBe(36);
  });

  it('keeps a view usable with the smallest and largest font size VS Code takes', () => {
    follow(100);
    expect(scaled(10)).toBeCloseTo(17.33);
    editorFont(6);
    stop();
    stop = followFontSize();
    expect(scaled(10)).toBeCloseTo(9.5);
  });
});

it('writes a size for a style', () => {
  expect(rem(16)).toBe('1.6rem');
});
