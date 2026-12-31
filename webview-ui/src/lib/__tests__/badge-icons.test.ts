import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudChanged, moveCloud } from '../badge-icons';

const badge = (cloud: boolean) => {
  const el = document.createElement('span');
  el.innerHTML = `<span class="badge-mark"><i class="codicon codicon-check"></i>${cloud ? '<i class="codicon codicon-cloud badge-cloud"></i>' : ''}</span><span class="ref-name">pay</span>`;
  document.body.append(el);
  return el;
};
const clouds = (el: Element) => el.querySelectorAll('.badge-cloud').length;

afterEach(() => { document.body.replaceChildren(); });

describe('the cloud of a badge', () => {
  it('comes from nothing as the branch gets an upstream', () => {
    const now = badge(true);
    const animate = vi.fn<(el: Element, frames: Keyframe[]) => void>();
    moveCloud(now, badge(false), animate)();
    expect(animate).toHaveBeenCalledOnce();
    const [icon, frames] = animate.mock.calls[0];
    expect(icon).toBe(now.querySelector('.badge-cloud'));
    expect(frames.map(({ opacity }) => opacity)).toEqual([0, 1]);
    expect(clouds(now)).toBe(1);
  });

  it('is there until it has gone, as the branch loses it', () => {
    const now = badge(false);
    const animate = vi.fn<(el: Element, frames: Keyframe[]) => void>();
    const undo = moveCloud(now, badge(true), animate);
    expect(clouds(now)).toBe(1);
    expect(animate.mock.calls[0][1].map(({ opacity }) => opacity)).toEqual([1, 0]);
    undo();
    expect(clouds(now)).toBe(0);
  });

  it('is told apart from one that stays', () => {
    expect([[true, true], [false, false], [true, false], [false, true]].map(([a, b]) => cloudChanged(badge(a), badge(b)))).toEqual([false, false, true, true]);
  });
});
