import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { slideMark } from '../actions/slide-mark';
import { uiStore } from '../stores/ui.svelte';

const buttons = () => [...document.querySelectorAll<HTMLElement>('button')];
const animate = () => vi.spyOn(Element.prototype, 'animate');
let mark: ReturnType<typeof slideMark>;

async function pick(n: number) {
  buttons().forEach((b, i) => b.classList.toggle('active', i === n));
  mark.update();
  await tick();
}

beforeEach(() => {
  document.body.innerHTML = '<div><button class="active"></button><button></button></div>';
  buttons().forEach((b, i) => {
    Object.defineProperty(b, 'offsetLeft', { value: i * 50 });
    Object.defineProperty(b, 'offsetWidth', { value: 40 + i * 10 });
  });
  mark = slideMark(document.querySelector('div')!, 0);
});
afterEach(() => { document.body.replaceChildren(); });

describe('slideMark', () => {
  it('slides the mark from the button that had it, and only when that changes', async () => {
    const calls = animate();
    await pick(0);
    expect(calls).not.toHaveBeenCalled();
    await pick(1);
    expect(calls.mock.contexts).toEqual([buttons()[1]]);
    expect(calls.mock.calls[0][0]).toEqual([{ translate: '-50px', width: '40px' }, { translate: '0px', width: '50px' }]);
  });

  it('moves at once with motion off', async () => {
    uiStore.animations = false;
    const calls = animate();
    await pick(1);
    expect(calls).not.toHaveBeenCalled();
  });
});
