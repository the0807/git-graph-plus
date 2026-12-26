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
