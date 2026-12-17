import { describe, it, expect, beforeEach } from 'vitest';
import { fitPath } from '../fit-path';

// happy-dom has no layout: fake one where each character is 10px wide and the
// node shows `width` px, so "overflowing" means more than width/10 characters.
function makeNode(width: number): HTMLSpanElement {
  const node = document.createElement('span');
  Object.defineProperty(node, 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(node, 'scrollWidth', { configurable: true, get: () => (node.textContent ?? '').length * 10 });
  document.body.appendChild(node);
  return node;
}

describe('fitPath action', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('shows the full path when it fits', () => {
    const node = makeNode(200);
    fitPath(node, 'origin/release/v1.5');
    expect(node.textContent).toBe('origin/release/v1.5');
  });

  it('cuts the front behind "…", keeping as much of the tail as fits', () => {
    const node = makeNode(100); // 10 chars
    fitPath(node, 'origin/release/v1.5');
    expect(node.textContent).toBe('…ease/v1.5');
  });

  it('cuts inside a segment rather than only at a slash', () => {
    const node = makeNode(80); // 8 chars
    fitPath(node, 'origin/feature-qwerty');
    expect(node.textContent).toBe('…-qwerty');
  });

  it('refits when the path changes', () => {
    const node = makeNode(130);
    const action = fitPath(node, 'origin/release/v1.5');
    action.update('main');
    expect(node.textContent).toBe('main');
    action.destroy();
  });
});
