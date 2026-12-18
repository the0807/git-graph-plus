import { describe, it, expect, beforeEach } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import ImageDiff from '../ImageDiff.svelte';
import { postFromHost } from '../../../__tests__/host-reply';

interface ImagePayload { ref: string; path: string; base64: string; mimeType: string; }

function deliverImage(p: ImagePayload) {
  postFromHost('imageData', p);
}

beforeEach(() => {
  globalThis.__postedMessages = [];
});

const sides = (path = 'x.png') => ({ before: { ref: 'r1', path }, after: { ref: 'r2', path } });

/** Render with both sides loaded: swipe and onion skin need two images. */
async function renderLoaded() {
  const result = render(ImageDiff, sides());
  deliverImage({ ref: 'r1', path: 'x.png', base64: 'aGVsbG8=', mimeType: 'image/png' });
  deliverImage({ ref: 'r2', path: 'x.png', base64: 'aGVsbG8=', mimeType: 'image/png' });
  await waitFor(() => expect(result.container.querySelectorAll('.diff-image').length).toBe(2));
  return result;
}

describe('ImageDiff — requests', () => {
  it('requests the before and after sides it is given', async () => {
    render(ImageDiff, { before: { ref: 'abc~1', path: 'old.png' }, after: { ref: 'abc', path: 'new.png' } });
    await waitFor(() => {
      expect(globalThis.__postedMessages.length).toBeGreaterThanOrEqual(2);
    });
    const payloads = globalThis.__postedMessages
      .map(m => (m.data as { type?: string; payload?: { ref: string; path: string } }))
      .filter(d => d.type === 'getImageAtRef')
      .map(d => d.payload);
    expect(payloads).toEqual([{ ref: 'abc~1', path: 'old.png' }, { ref: 'abc', path: 'new.png' }]);
  });
});

describe('ImageDiff — mode switching', () => {
  it('renders three mode buttons and side-by-side is active by default', () => {
    const { container } = render(ImageDiff, sides());
    const buttons = container.querySelectorAll<HTMLButtonElement>('.image-diff-toolbar button');
    expect(buttons.length).toBe(3);
    expect(buttons[0].classList.contains('active')).toBe(true);
  });

  it('clicking Swipe activates swipe mode and renders the swipe divider', async () => {
    const { container } = await renderLoaded();
    const buttons = container.querySelectorAll<HTMLButtonElement>('.image-diff-toolbar button');
    await fireEvent.click(buttons[1]);
    expect(buttons[1].classList.contains('active')).toBe(true);
    expect(container.querySelector('.swipe-divider')).not.toBeNull();
  });

  it('clicking Onion Skin activates onion mode and renders the slider', async () => {
    const { container } = await renderLoaded();
    const buttons = container.querySelectorAll<HTMLButtonElement>('.image-diff-toolbar button');
    await fireEvent.click(buttons[2]);
    expect(buttons[2].classList.contains('active')).toBe(true);
    expect(container.querySelector('input[type="range"]')).not.toBeNull();
  });
});

describe('ImageDiff — image rendering', () => {
  it('shows Loading, not "No image", while both sides are still on their way', () => {
    const { container } = render(ImageDiff, sides());
    const placeholders = Array.from(container.querySelectorAll('.no-image')).map(e => e.textContent);
    expect(placeholders).toEqual(['Loading…', 'Loading…']);
  });

  it('with one side missing (an added image), only side by side is offered', async () => {
    const { container } = render(ImageDiff, sides());
    postFromHost('imageData', { ref: 'r1', path: 'x.png', base64: '', mimeType: 'image/png' });
    deliverImage({ ref: 'r2', path: 'x.png', base64: 'aGVsbG8=', mimeType: 'image/png' });
    await waitFor(() => expect(container.querySelector('.no-image')?.textContent).toBe('No image'));
    const buttons = container.querySelectorAll<HTMLButtonElement>('.image-diff-toolbar button');
    expect(buttons[1].disabled).toBe(true);
    expect(buttons[2].disabled).toBe(true);
    expect(container.querySelector('.diff-image')).not.toBeNull();
  });

  it('renders Before image when an imageData message matching the before side arrives', async () => {
    const { container } = render(ImageDiff, sides());
    deliverImage({ ref: 'r1', path: 'x.png', base64: 'aGVsbG8=', mimeType: 'image/png' });
    await waitFor(() => {
      const noImage = container.querySelectorAll('.no-image').length;
      expect(noImage).toBeLessThan(2);
    });
    const imgs = container.querySelectorAll<HTMLImageElement>('.diff-image');
    expect(imgs.length).toBeGreaterThan(0);
    expect(imgs[0].src).toContain('data:image/png;base64,');
  });

  it('ignores imageData for unrelated paths', async () => {
    const { container } = render(ImageDiff, sides());
    deliverImage({ ref: 'r1', path: 'other.png', base64: 'aGVsbG8=', mimeType: 'image/png' });
    // Should still show two "No image" placeholders
    await new Promise(r => setTimeout(r, 30));
    expect(container.querySelectorAll('.no-image').length).toBe(2);
  });
});

describe('ImageDiff — swipe interaction', () => {
  it('moves the divider from the keyboard, as a slider', async () => {
    const { container } = await renderLoaded();
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.image-diff-toolbar button')[1]);
    const divider = container.querySelector<HTMLDivElement>('.swipe-divider')!;
    expect(divider.tabIndex).toBe(0);
    expect(divider.getAttribute('aria-valuenow')).toBe('50');
    await fireEvent.keyDown(divider, { key: 'ArrowRight' });
    expect(divider.getAttribute('aria-valuenow')).toBe('55');
    await fireEvent.keyDown(divider, { key: 'ArrowLeft', shiftKey: true });
    expect(divider.getAttribute('aria-valuenow')).toBe('54');
    await fireEvent.keyDown(divider, { key: 'End' });
    expect(divider.style.left).toBe('100%');
    await fireEvent.keyDown(divider, { key: 'ArrowRight' });
    expect(divider.getAttribute('aria-valuenow')).toBe('100');
  });

  it('mousedown on divider then mousemove updates clip position', async () => {
    const { container } = await renderLoaded();
    // switch to swipe mode
    const buttons = container.querySelectorAll<HTMLButtonElement>('.image-diff-toolbar button');
    await fireEvent.click(buttons[1]);
    const divider = container.querySelector<HTMLDivElement>('.swipe-divider')!;
    expect(divider).not.toBeNull();
    // Stub getBoundingClientRect on the container so handleSwipeMove computes
    // a real percentage instead of NaN.
    const swipeContainer = container.querySelector<HTMLDivElement>('.swipe-container')!;
    swipeContainer.getBoundingClientRect = () => ({
      x: 0, y: 0, top: 0, left: 0, right: 400, bottom: 100, width: 400, height: 100, toJSON() {},
    });
    await fireEvent.mouseDown(divider, { clientX: 200 });
    // mousemove fires on window (svelte:window onmousemove)
    await fireEvent.mouseMove(window, { clientX: 100 });
    // expected ratio = 100/400 = 25%
    expect(divider.style.left).toBe('25%');
    // mouseup releases — further mousemove no longer affects position
    await fireEvent.mouseUp(window);
    await fireEvent.mouseMove(window, { clientX: 300 });
    expect(divider.style.left).toBe('25%');
  });

  it('mouse drag clamps the position to [0, 100]', async () => {
    const { container } = await renderLoaded();
    const buttons = container.querySelectorAll<HTMLButtonElement>('.image-diff-toolbar button');
    await fireEvent.click(buttons[1]);
    const divider = container.querySelector<HTMLDivElement>('.swipe-divider')!;
    const swipeContainer = container.querySelector<HTMLDivElement>('.swipe-container')!;
    swipeContainer.getBoundingClientRect = () => ({
      x: 0, y: 0, top: 0, left: 0, right: 200, bottom: 100, width: 200, height: 100, toJSON() {},
    });
    await fireEvent.mouseDown(divider, { clientX: 100 });
    await fireEvent.mouseMove(window, { clientX: -500 }); // would yield -250%
    expect(divider.style.left).toBe('0%');
    await fireEvent.mouseMove(window, { clientX: 5000 }); // would yield 2500%
    expect(divider.style.left).toBe('100%');
    await fireEvent.mouseUp(window);
  });

  it('mousemove without prior mousedown does not change position', async () => {
    const { container } = await renderLoaded();
    const buttons = container.querySelectorAll<HTMLButtonElement>('.image-diff-toolbar button');
    await fireEvent.click(buttons[1]);
    const divider = container.querySelector<HTMLDivElement>('.swipe-divider')!;
    const before = divider.style.left;
    await fireEvent.mouseMove(window, { clientX: 999 });
    expect(divider.style.left).toBe(before);
  });
});

describe('ImageDiff — image info & onion slider', () => {
  it('formatBytes formats bytes/KB/MB depending on size', async () => {
    // happy-dom does not fire Image.onload when src is assigned, so loadImageInfo's
    // callback never runs. Stub Image to invoke onload synchronously on src set.
    const OriginalImage = globalThis.Image;
    class StubImage {
      onload: (() => void) | null = null;
      naturalWidth = 100;
      naturalHeight = 50;
      private _src = '';
      set src(v: string) { this._src = v; queueMicrotask(() => this.onload?.()); }
      get src() { return this._src; }
    }
    (globalThis as unknown as { Image: typeof StubImage }).Image = StubImage;
    try {
      const { container } = render(ImageDiff, sides());
      // Three sizes: B (< 1024), KB (< 1MB), MB (>= 1MB).
      // base64.length * 3/4 = bytes — so 12-char base64 ≈ 9 bytes (B branch),
      // 2000-char ≈ 1500 bytes (KB branch), 2,000,000-char ≈ 1.5MB (MB branch).
      deliverImage({ ref: 'r1', path: 'x.png', base64: 'aGVsbG8=', mimeType: 'image/png' });
      await new Promise(r => setTimeout(r, 0));
      await waitFor(() => {
        const info = container.querySelector('.image-info');
        expect(info?.textContent).toMatch(/B\)|KB\)|MB\)/);
      });

      // Re-render with bigger payload to hit KB branch
      const k = render(ImageDiff, sides('k.png'));
      deliverImage({ ref: 'r1', path: 'k.png', base64: 'a'.repeat(2000), mimeType: 'image/png' });
      await new Promise(r => setTimeout(r, 0));
      await waitFor(() => {
        const info = k.container.querySelector('.image-info');
        expect(info?.textContent).toMatch(/KB\)/);
      });

      // Re-render with multi-MB payload to hit MB branch
      const m = render(ImageDiff, sides('m.png'));
      deliverImage({ ref: 'r1', path: 'm.png', base64: 'a'.repeat(2_000_000), mimeType: 'image/png' });
      await new Promise(r => setTimeout(r, 0));
      await waitFor(() => {
        const info = m.container.querySelector('.image-info');
        expect(info?.textContent).toMatch(/MB\)/);
      });
    } finally {
      globalThis.Image = OriginalImage;
    }
  });

  it('onion slider updates the overlay opacity', async () => {
    const { container } = await renderLoaded();
    // switch to onion mode
    const buttons = container.querySelectorAll<HTMLButtonElement>('.image-diff-toolbar button');
    await fireEvent.click(buttons[2]);
    await waitFor(() => expect(container.querySelector('.onion-overlay')).not.toBeNull());
    const range = container.querySelector<HTMLInputElement>('input[type="range"]')!;
    await fireEvent.input(range, { target: { value: '0.9' } });
    await waitFor(() => {
      const overlay = container.querySelector<HTMLImageElement>('.onion-overlay');
      expect(overlay?.style.opacity).toBe('0.9');
    });
  });
});
