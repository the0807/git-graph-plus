import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { leaveCopy } from '../leave-copy';
import { uiStore } from '../stores/ui.svelte';

const copies = () => [...document.querySelectorAll<HTMLElement>('.motion-leave')];
let node: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '<style>.motion-leave { animation-name: overlay-out; }</style><div class="box"><input id="name"><input type="checkbox"><textarea></textarea><p></p></div>';
  node = document.querySelector<HTMLElement>('.box')!;
});
afterEach(() => { document.body.replaceChildren(); });

describe('leaveCopy', () => {
  it('leaves a copy with what was typed and ticked, which nobody can use', () => {
    node.querySelector('input')!.value = 'feature/x';
    node.querySelector<HTMLInputElement>('[type=checkbox]')!.checked = true;
    node.querySelector('textarea')!.value = 'why';
    expect(leaveCopy(node)).toEqual({ duration: 0 });
    const [copy] = copies();
    expect([...copy.querySelectorAll<HTMLInputElement>('input, textarea')].map(f => (f.type === 'checkbox' ? f.checked : f.value))).toEqual(['feature/x', true, 'why']);
    expect(copy.inert).toBe(true);
    expect(copy.querySelector('[id]')).toBeNull();
  });

  it('keeps a copied SVG mask usable after the original is removed', () => {
    node.insertAdjacentHTML('beforeend', `
      <svg>
        <defs><mask id="rail-cutouts"><rect width="10" height="10" fill="white" /></mask></defs>
        <path mask="url(#rail-cutouts)" d="M 5 0 L 5 10" />
      </svg>
    `);
    leaveCopy(node);
    const [copy] = copies();
    const mask = copy.querySelector('mask')!;
    expect(mask).not.toBeNull();
    expect(mask.id).not.toBe('');
    expect(mask.id).not.toBe('rail-cutouts');
    node.remove();
    expect(document.getElementById(mask.id)).toBe(mask);
    expect(copy.querySelector('path')!.getAttribute('mask')).toBe(`url(#${mask.id})`);
  });

  it('keeps the line height of smaller text, and the look of what has the focus', () => {
    node.style.cssText = 'font-size: 10px; line-height: 14px';
    const input = node.querySelector('input')!;
    document.querySelector('style')!.append('input:focus { background-color: rgb(1, 2, 3); }');
    input.focus();
    leaveCopy(node);
    const [copy] = copies();
    expect(copy.style.lineHeight).toBe('1.4');
    expect(copy.querySelector('input')!.style.backgroundColor).toBe('rgb(1, 2, 3)');
  });

  it('puts the copy where the element was seen, not moved twice', () => {
    node.style.transform = 'translateX(-50%)';
    leaveCopy(node);
    expect(copies()[0].style.transform).toBe('none');
  });

  it('takes the copy away at the end of its own animation', () => {
    leaveCopy(node);
    copies()[0].querySelector('p')!.dispatchEvent(new Event('animationend', { bubbles: true }));
    expect(copies()).toHaveLength(1);
    copies()[0].dispatchEvent(new Event('animationend'));
    expect(copies()).toHaveLength(0);
  });

  it('leaves none with motion off, or when nothing would animate it', () => {
    uiStore.animations = false;
    leaveCopy(node);
    expect(copies()).toHaveLength(0);
    uiStore.animations = true;
    document.querySelector('style')!.remove();
    leaveCopy(node);
    expect(copies()).toHaveLength(0);
  });
});
