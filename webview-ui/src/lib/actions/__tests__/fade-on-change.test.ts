import { afterEach, expect, it, vi } from 'vitest';
import { uiStore } from '../../stores/ui.svelte';
import { fadeOnChange } from '../fade-on-change';

afterEach(() => { vi.restoreAllMocks(); uiStore.animations = true; });

it('fades in only when another value is chosen, and not with motion off', () => {
  const animate = vi.spyOn(Element.prototype, 'animate').mockReturnValue({} as Animation);
  const { update } = fadeOnChange(document.createElement('div'), 'graph');
  update('graph');
  expect(animate).not.toHaveBeenCalled();
  update('log');
  expect(animate).toHaveBeenCalledOnce();
  uiStore.animations = false;
  update('graph');
  expect(animate).toHaveBeenCalledOnce();
});

it('lets a running fade go on when the value changes again', () => {
  const fade = { playState: 'running' };
  const animate = vi.spyOn(Element.prototype, 'animate').mockReturnValue(fade as Animation);
  const { update } = fadeOnChange(document.createElement('div'), 'a');
  update('b');
  update('c');
  expect(animate).toHaveBeenCalledOnce();
  fade.playState = 'finished';
  update('d');
  expect(animate).toHaveBeenCalledTimes(2);
});
