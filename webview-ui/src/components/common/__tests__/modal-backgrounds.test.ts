import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';

const COMPONENTS = resolve(__dirname, '../..');

describe('dialogs', () => {
  // A dialog has the widget background. The page's and the toolbar's differ
  // from it in many themes, so a part painted with one stands out as a patch.
  it('paint none of their parts with the background of the page or the toolbar', () => {
    const dialogs = readdirSync(COMPONENTS, { recursive: true, encoding: 'utf8' })
      .filter(file => file.endsWith('.svelte'))
      .map(file => ({ file, source: readFileSync(join(COMPONENTS, file), 'utf8') }))
      .filter(({ source }) => /import Modal from/.test(source));
    expect(dialogs.length).toBeGreaterThan(20);
    const patches = dialogs.flatMap(({ file, source }) =>
      [...source.matchAll(/background(?:-color)?:\s*var\(--bg-(?:primary|secondary)\)/g)].map(match => `${file}: ${match[0]}`));
    expect(patches).toEqual([]);
  });
});
