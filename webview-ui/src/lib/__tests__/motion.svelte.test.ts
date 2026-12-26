import { readFileSync } from 'fs';
import * as path from 'path';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { followMotionSetting, motionOff } from '../motion.svelte';
import { uiStore } from '../stores/ui.svelte';

describe('the animations setting', () => {
  it('is on by default, and marks the page while it is off', () => {
    const marked = () => document.documentElement.classList.contains('no-motion');
    const stop = $effect.root(() => followMotionSetting());
    flushSync();
    expect([motionOff(), marked()]).toEqual([false, false]);
    uiStore.animations = false;
    flushSync();
    expect([motionOff(), marked()]).toEqual([true, true]);
    uiStore.animations = true;
    flushSync();
    expect(marked()).toBe(false);
    stop();
  });

  it("leaves the tint of HEAD's row, which says where a jump went", () => {
    const css = readFileSync(path.resolve(__dirname, '../../styles/motion.css'), 'utf8');
    const off = /\.no-motion :is\(([^)]*)\)/.exec(css)?.[1] ?? '';
    expect(off).toContain('.motion-dialog');
    expect(off).not.toContain('row-flash');
  });
});
