import { describe, expect, it } from 'vitest';
import { cardPlace, cardPlaceInside, cardSide } from '../card-place';

const { innerWidth, innerHeight } = window;
const anchorAt = (left: number, top: number) => new DOMRect(left, top, 50, 16);

describe('cardSide', () => {
  it('goes under its anchor, over it where only that has the room, and to the larger side where none has', () => {
    expect(cardSide(anchorAt(0, 100), 200)).toEqual({ below: true, style: 'top: 122px;' });
    expect(cardSide(anchorAt(0, innerHeight - 50), 200)).toEqual({ below: false, style: 'bottom: 56px;' });
    expect(cardSide(anchorAt(0, 100), innerHeight).below).toBe(true);
    expect(cardSide(anchorAt(0, innerHeight - 100), innerHeight).below).toBe(false);
  });
});

describe('cardPlace', () => {
  it('stays between the sides of the view', () => {
    const size = { width: 300, height: 100 };
    expect(cardPlace(anchorAt(0, 100), size).style).toBe('left: 10px; top: 122px;');
    expect(cardPlace(anchorAt(innerWidth - 60, 100), size).style).toBe(`left: ${innerWidth - 310}px; top: 122px;`);
  });
});

describe('cardPlaceInside', () => {
  it('covers its anchor rather than leave the view', () => {
    const tall = { width: 300, height: innerHeight - 40 };
    expect(cardPlaceInside(anchorAt(100, 100), tall)).toEqual({ below: false, style: 'left: 100px; top: 10px;' });
    expect(cardPlaceInside(anchorAt(0, 100), tall, 4).style).toBe('left: 4px; top: 4px;');
  });
});
