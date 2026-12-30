import { afterEach, describe, expect, it } from 'vitest';
import { barSlide } from '../bar-slide';

describe('barSlide', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('starts from no room at all, its border and the gap beside it included', () => {
    document.body.innerHTML = '<div style="column-gap: 8px"><button style="width: 26px; border: 1px solid"></button></div>';
    const { css } = barSlide(document.querySelector('button')!);
    expect(css(0)).toContain('width: 0px; margin-inline-start: -10px; opacity: 0');
    expect(css(1)).toContain('width: 26px; margin-inline-start: 0px; opacity: 1');
  });
});
