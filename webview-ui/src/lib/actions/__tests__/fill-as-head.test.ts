import { tick } from 'svelte';
import { afterEach, expect, it } from 'vitest';
import { uiStore } from '../../stores/ui.svelte';
import { fillAsHead } from '../fill-as-head';

afterEach(() => { uiStore.animations = true; });

it('fills a badge as its branch is checked out, and empties it as another one is', async () => {
  const badge = document.createElement('span');
  const { update } = fillAsHead(badge, false);
  update(false);
  expect(badge.className).toBe('');
  update(true);
  await tick();
  expect(badge.className).toBe('motion-fill');
  update(false);
  await tick();
  expect(badge.className).toBe('motion-drain');
  badge.dispatchEvent(new Event('animationend'));
  expect(badge.className).toBe('');
});

it('changes at once with motion off', async () => {
  uiStore.animations = false;
  const badge = document.createElement('span');
  fillAsHead(badge, false).update(true);
  await tick();
  expect(badge.className).toBe('');
});
