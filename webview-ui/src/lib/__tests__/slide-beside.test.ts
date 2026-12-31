import { afterEach, describe, expect, it, vi } from 'vitest';
import { slideBeside } from '../slide-beside';
import { uiStore } from '../stores/ui.svelte';

type Box = { left: number; width: number };

/** A row whose children are at `before`, and at `after` once it is laid out again. */
function slide(before: Box[], after: Box[]) {
  let boxes = before;
  let frame: FrameRequestCallback = () => {};
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { frame = run; return 1; });
  const row = document.createElement('div');
  const animate = before.map((_, i) => {
    const el = document.createElement('span');
    el.style.borderRadius = '4px';
    el.getBoundingClientRect = () => new DOMRect(boxes[i].left, 0, boxes[i].width, 20);
    row.append(el);
    return (el.animate = vi.fn<HTMLElement['animate']>());
  });
  document.body.append(row);
  slideBeside(row);
  boxes = after;
  frame(0);
  return animate.map(({ mock }) => mock.calls.map(([keyframes]) => keyframes));
}

describe('slideBeside', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    uiStore.animations = true;
  });

  it('uncovers what got wider as what is beside it moves away', () => {
    expect(slide([{ left: 0, width: 100 }, { left: 105, width: 200 }], [{ left: 0, width: 123 }, { left: 128, width: 200 }])).toEqual([
      [[{ clipPath: 'inset(0 23px 0 0 round 4px)' }, { clipPath: 'inset(0 0px 0 0 round 4px)' }]],
      [[{ translate: '-23px 0' }, { translate: '0 0' }]],
    ]);
  });

  it('only moves what is beside something that got narrower', () => {
    expect(slide([{ left: 0, width: 123 }, { left: 128, width: 200 }], [{ left: 0, width: 100 }, { left: 105, width: 200 }])).toEqual([
      [], [[{ translate: '23px 0' }, { translate: '0 0' }]],
    ]);
  });

  it('moves nothing with animations off', () => {
    uiStore.animations = false;
    expect(slide([{ left: 0, width: 100 }], [{ left: 50, width: 150 }])).toEqual([[]]);
  });
});
