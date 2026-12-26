import { readFileSync } from 'fs';
import { resolve } from 'path';
import { afterEach, describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8');

describe('the footer of a dialog', () => {
  afterEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
  });

  function footerShadow(bodyClass: string): string {
    const component = /<style>([\s\S]*)<\/style>/.exec(read('../Modal.svelte'))?.[1] ?? '';
    const style = document.createElement('style');
    style.textContent = read('../../../styles/modal.css') + component.replace(/:global\(([^)]*)\)/g, '$1');
    document.head.append(style);
    document.body.innerHTML = `<div class="${bodyClass}"><div class="modal-footer"></div></div>`;
    return getComputedStyle(document.querySelector('.modal-footer')!).boxShadow;
  }

  it('covers the gap above it, where the content scrolls beneath', () => {
    expect(footerShadow('modal-body')).toContain('-6px');
  });

  // Interactive Rebase: the last commit of its list was cut off.
  it('covers nothing in a body that is a flex column, as the gap is its own there', () => {
    expect(footerShadow('modal-body modal-body--fill')).toBe('none');
  });
});
