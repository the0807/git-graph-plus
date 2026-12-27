import { readdirSync, readFileSync } from 'fs';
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

  it('takes the time of every transition from motion.css', () => {
    const src = path.resolve(__dirname, '../..');
    const own = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .map(file => file.replaceAll('\\', '/'))
      .filter(file => /\.(svelte|css)$/.test(file) && file !== 'styles/motion.css')
      .filter(file => /\btransition: [^;{}]*\d(s|ms)\b/.test(readFileSync(path.join(src, file), 'utf8')));
    // The graph dims as it reloads, timed with its own delay.
    expect(own).toEqual(['components/graph/CommitGraph.svelte']);
  });

  it('covers every component that moves or resizes something with a transition', () => {
    const dir = path.resolve(__dirname, '../../components');
    const moving = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter(file => file.endsWith('.svelte'))
      .map(file => ({ file, text: readFileSync(path.join(dir, file), 'utf8') }))
      .filter(({ text }) => /transition:[^;{}]*\b(transform|translate|scale|rotate|width|height|left|top|all)\b[^;{}]*;/.test(text));
    expect(moving.length).toBeGreaterThan(0);
    expect(moving.filter(({ text }) => !text.includes('motion-moves')).map(({ file }) => file)).toEqual([]);
  });
});
