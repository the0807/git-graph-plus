import { expect, it } from 'vitest';
import { cutWidth } from '../snug-ellipsis';

it('is as wide as the letters that fit with the ellipsis', () => {
  expect([100, 49, 40, 9].map(room => cutWidth('feature/pay'.length, room, 12, end => end * 10))).toEqual([92, 42, 32, 12]);
});
