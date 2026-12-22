import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');

// The fill follows the theme's button color, which can be a pale one: a fixed
// white mark is hard to see there, the color of the button's text is not.
it('draws the mark on a checked control in the text color of a button', () => {
  const rules = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter(file => /\.(svelte|css)$/.test(file))
    .flatMap(file => [...readFileSync(join(SRC, file), 'utf8').matchAll(/^ *([^\n{}]*checked[^\n{}]*::after\)?) \{([^}]*)\}/gm)]
      .map(([, selector, body]) => ({ name: `${file}: ${selector}`, selector, body })))
    .filter(({ selector }) => !/--danger/.test(selector));
  expect(rules.length).toBeGreaterThanOrEqual(5);
  // A mark in the button color itself stands on an unfilled control.
  const follows = /(?:border|background): (?:solid )?var\(--vscode-button-(?:foreground|background), /;
  expect(rules.filter(({ body }) => !follows.test(body)).map(({ name }) => name)).toEqual([]);
});
