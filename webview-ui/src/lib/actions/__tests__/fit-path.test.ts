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

  it('drops leading segments behind "…/" until the rest fits', () => {
    const node = makeNode(140); // 14 chars: '…/release/v1.5' fits, the full 19 don't
    fitPath(node, 'origin/release/v1.5');
    expect(node.textContent).toBe('…/release/v1.5');
  });

  it('keeps dropping down to the last segment', () => {
    const node = makeNode(70); // 7 chars
    fitPath(node, 'origin/release/v1.5');
    expect(node.textContent).toBe('…/v1.5');
  });

  it('leaves the last segment alone for CSS to clip when even it does not fit', () => {
    const node = makeNode(30);
    fitPath(node, 'origin/release/v1.5');
    // Not '…/v1.5', which CSS would clip to '…/v…' with an ellipsis at both ends.
    expect(node.textContent).toBe('v1.5');
  });

  it('refits when the path changes', () => {
    const node = makeNode(130);
    const action = fitPath(node, 'origin/release/v1.5');
    action.update('main');
    expect(node.textContent).toBe('main');
    action.destroy();
  });
});
