import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';

const COMPONENTS = resolve(__dirname, '../components');

const styles = readdirSync(COMPONENTS, { recursive: true, encoding: 'utf8' })
  .filter(file => file.endsWith('.svelte'))
  .map(file => ({ file: file.replaceAll('\\', '/'), css: /<style>([\s\S]*)<\/style>/.exec(readFileSync(join(COMPONENTS, file), 'utf8'))?.[1].replace(/\/\*[\s\S]*?\*\//g, '') ?? '' }));

/** The declarations with a value of their own, which would drift from the other views. */
const own = (pattern: RegExp) => styles.flatMap(({ file, css }) => [...css.matchAll(pattern)].map(([found]) => `${file}: ${found.trim()}`));

describe('the styles of the components', () => {
  it('are read', () => {
    expect(styles.filter(({ css }) => css).length).toBeGreaterThan(60);
  });

  it('take their grays from tokens.css, but for the fallback of a theme color', () => {
    expect(own(/^.*(?<!var\(--vscode-[\w-]+, )rgba\(128, ?128, ?128,.*$/gm)).toEqual([]);
  });

  it('take the shadow of what floats over a view from tokens.css', () => {
    // The one of the handle that lies on an image.
    expect(own(/box-shadow: 0 \d+px \d+px [^;]*/g).map(found => found.split(':')[0])).toEqual(['common/ImageSwipe.svelte']);
  });

  it('take their corners from tokens.css, but for circles and straight edges', () => {
    expect(own(/border-radius: [^;]*;/g).filter(found => !/: (?:var\(--radius-[a-z]+\)|50%|0|inherit);$/.test(found))).toEqual([]);
  });

  it('take their sizes from the font size of the editor: rem, not px', () => {
    // Lines (borders, outlines, shadows) keep their width, as do small moves
    // and what the user sets (the bar of a badge). The diff goes by the font itself.
    const fixed = /^(?:border(?!-radius)|outline|box-shadow|-webkit-text-stroke|backdrop-filter|transform|translate|background|--checkerboard|--diff-)/;
    const sizes = own(/[\w-]+:[^;{}]*\dpx[^;{}]*;/g).filter(found => {
      const css = found.slice(found.indexOf(': ') + 2);
      const value = css.replace(/var\(--[\w-]+, *\d+px\)/g, '').replace(/\+ 2px/g, '');
      return !fixed.test(css) && /(?<![\d.])(?:[2-9]|\d{2,})(?:\.\d+)?px/.test(value);
    });
    expect(sizes).toEqual([]);
  });

  it('ask the page for its width in rem too, which a media query cannot', () => {
    expect(own(/@(?:media|container)[^{]*\d(?:px|em)?\)[^{]*\{/g).filter(found => !/@container[^{]*\drem\)/.test(found))).toEqual([]);
  });
});
