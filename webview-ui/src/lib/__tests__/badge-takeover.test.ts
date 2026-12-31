import { afterEach, describe, expect, it, vi } from 'vitest';
import { takeOver } from '../badge-takeover';

const badge = (name: string, icons: string[], cut = '') => {
  const el = document.createElement('span');
  el.className = 'ref-badge';
  el.innerHTML = `<span class="badge-mark">${icons.map(icon => `<i class="codicon ${icon}"></i>`).join('')}</span><span class="ref-name" style="max-width: ${cut}">${name}</span>`;
  document.body.append(el);
  return el;
};

/** Runs it, and lists what moves by the class of the element. */
function start(cut = '') {
  const [old, now] = [badge('origin/pay', ['codicon-cloud'], cut), badge('pay', ['codicon-check', 'codicon-cloud badge-cloud'])];
  now.classList.add('badge-head');
  const animate = vi.fn<(el: Element, frames: Keyframe[]) => void>();
  const undo = takeOver({ badge: now, old, prefix: 'origin/', delay: 110, duration: 200, animate });
  const moved = animate.mock.calls.map(([el, frames]) => `${el.classList.item(el.classList.contains('codicon') ? 1 : 0)}: ${Object.keys(frames[0]).join(' ')}`);
  return { now, undo, moved };
}

afterEach(() => { document.body.replaceChildren(); });

describe('takeOver', () => {
  it("starts with the remote's name, and brings only the icon that is new", () => {
    const { now, moved } = start();
    expect([...now.querySelectorAll('.ref-name')].map(name => name.textContent)).toEqual(['origin/pay', 'origin/']);
    expect(moved).toEqual(['ref-name: textIndent', 'codicon-check: width marginRight marginLeft opacity', 'ref-badge: columnGap', 'ref-name: opacity']);
    expect([now.classList.contains('motion-fill'), now.classList.contains('badge-head'), now.style.animationDelay, now.style.animationDuration, now.style.animationFillMode]).toEqual([true, true, '110ms', '200ms', 'both']);
  });

  it('starts as wide as a name that was cut', () => {
    expect(start('80px').moved).toContain('ref-name: maxWidth');
  });

  it('leaves the badge as it was at the end', () => {
    const { now, undo } = start();
    undo();
    expect([now.textContent, now.className, now.getAttribute('style') || null]).toEqual(['pay', 'ref-badge badge-head', null]);
  });
});
