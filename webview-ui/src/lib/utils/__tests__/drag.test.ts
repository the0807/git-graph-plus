import { describe, it, expect, vi, afterEach } from 'vitest';
import { trackDrag } from '../drag';

const mouse = (type: string, x: number, y: number) =>
  window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y }));

afterEach(() => {
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
});

describe('trackDrag', () => {
  it('reports the offset from the starting point until mouseup', () => {
    const onMove = vi.fn();
    const onEnd = vi.fn();
    trackDrag(new MouseEvent('mousedown', { clientX: 10, clientY: 20 }), onMove, { onEnd });
    mouse('mousemove', 15, 12);
    expect(onMove).toHaveBeenLastCalledWith(5, -8);
    mouse('mouseup', 15, 12);
    expect(onEnd).toHaveBeenCalledTimes(1);
    mouse('mousemove', 50, 50);
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  it('holds the cursor while dragging and restores it after', () => {
    trackDrag(new MouseEvent('mousedown'), () => {}, { cursor: 'col-resize' });
    expect(document.body.style.cursor).toBe('col-resize');
    mouse('mouseup', 0, 0);
    expect(document.body.style.cursor).toBe('');
  });

  it('can be ended early, once', () => {
    const onEnd = vi.fn();
    const onMove = vi.fn();
    const end = trackDrag(new MouseEvent('mousedown'), onMove, { cursor: 'row-resize', onEnd });
    end();
    end();
    mouse('mousemove', 5, 5);
    expect(onMove).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(document.body.style.cursor).toBe('');
  });
});
