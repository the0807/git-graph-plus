import { readFileSync } from 'fs';
import { resolve } from 'path';
import { afterEach, describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8');

// The body's scrollbar went down beside the buttons while they were in the part
// that scrolls. They are placed on the dialog, which only works while nothing
// between the two is positioned.
describe('the footer of a dialog', () => {
  afterEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
  });

  function position(selector: string, footer: string): string {
    const component = /<style>([\s\S]*)<\/style>/.exec(read('../Modal.svelte'))?.[1] ?? '';
    const style = document.createElement('style');
    style.textContent = read('../../../styles/modal.css') + component.replace(/:global\(((?:[^()]|\([^()]*(?:\([^()]*\))?[^()]*\))*)\)/g, '$1');
    document.head.append(style);
    document.body.innerHTML = `<div class="modal"><div class="modal-body">${footer}</div></div>`;
    return getComputedStyle(document.querySelector(selector)!).position;
  }

  const BUTTONS = '<div class="form-actions"></div>';
  it.each([
    ['.modal-footer', `<div class="modal-footer">${BUTTONS}</div>`],
    ['.form-actions', BUTTONS],
  ])('is out of the part that scrolls (%s)', (selector, footer) => {
    expect(position(selector, footer)).toBe('absolute');
    expect(position('.modal', footer)).toBe('relative');
    expect(['', 'static']).toContain(position('.modal-body', footer));
  });
});
