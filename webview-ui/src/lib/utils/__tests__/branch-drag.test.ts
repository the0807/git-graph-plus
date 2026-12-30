import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BranchDrag } from '../branch-drag.svelte';

function badge(name: string): HTMLElement {
  const el = document.createElement('span');
  el.className = 'ref-badge';
  el.dataset.dropBranch = name;
  el.textContent = name;
  document.body.appendChild(el);
  return el;
}

/** What pointerDown reads from its event (currentTarget is the badge). */
function down(el: HTMLElement, x: number, y: number, mods: Partial<PointerEvent> = {}): PointerEvent {
  return { button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, currentTarget: el, clientX: x, clientY: y, ...mods } as unknown as PointerEvent;
}
const pointer = (type: string, x: number, y: number) =>
  window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y }));

describe('BranchDrag', () => {
  let onDrop: ReturnType<typeof vi.fn<(source: string, target: string, x: number, y: number) => void>>;
  let drag: BranchDrag;
  let source: HTMLElement;
  let target: HTMLElement;
  let underCursor: HTMLElement | null;

  beforeEach(() => {
    document.body.innerHTML = '';
    source = badge('feature');
    target = badge('main');
    underCursor = null;
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => underCursor);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    onDrop = vi.fn();
    drag = new BranchDrag({ scrollContainer: () => undefined, onDrop });
  });

  afterEach(() => {
    drag.end();
    vi.restoreAllMocks();
  });

  it('does not start a drag for a move under the threshold', () => {
    drag.pointerDown(down(source, 10, 10), 'feature');
    pointer('pointermove', 12, 11);
    expect(drag.source).toBeNull();
    pointer('pointerup', 12, 11);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('drops one branch on another and cleans up the ghost', () => {
    drag.pointerDown(down(source, 10, 10), 'feature');
    underCursor = target;
    pointer('pointermove', 60, 40);
    expect(drag.source).toBe('feature');
    expect(drag.over).toBe('main');
    expect(document.body.classList.contains('pointer-dragging')).toBe(true);
    expect(document.querySelectorAll('.ref-badge')).toHaveLength(3); // the ghost clone

    pointer('pointerup', 60, 40);
    expect(onDrop).toHaveBeenCalledWith('feature', 'main', 60, 40);
    expect(drag.source).toBeNull();
    expect(document.body.classList.contains('pointer-dragging')).toBe(false);
    expect(document.querySelectorAll('.ref-badge')).toHaveLength(2);
  });

  it('does not drop a branch on itself', () => {
    drag.pointerDown(down(source, 10, 10), 'feature');
    underCursor = source;
    pointer('pointermove', 60, 40);
    expect(drag.over).toBeNull();
    pointer('pointerup', 60, 40);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('cancels on Escape', () => {
    drag.pointerDown(down(source, 10, 10), 'feature');
    underCursor = target;
    pointer('pointermove', 60, 40);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(drag.source).toBeNull();
    pointer('pointerup', 60, 40);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('ends when the window loses focus, as on a release outside the webview', () => {
    drag.pointerDown(down(source, 10, 10), 'feature');
    underCursor = target;
    pointer('pointermove', 60, 40);
    window.dispatchEvent(new Event('blur'));
    expect(drag.source).toBeNull();
    expect(document.body.classList.contains('pointer-dragging')).toBe(false);
    expect(document.querySelectorAll('.ref-badge')).toHaveLength(2);
  });

  it('ignores a modified or non-primary press', () => {
    drag.pointerDown(down(source, 10, 10, { shiftKey: true }), 'feature');
    drag.pointerDown(down(source, 10, 10, { button: 2 }), 'feature');
    pointer('pointermove', 60, 40);
    expect(drag.source).toBeNull();
  });
});
