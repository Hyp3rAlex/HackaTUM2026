import { describe, expect, it } from 'vitest';
import { rimOffset } from './liquidGlass';

describe('liquid glass map', () => {
  it('is neutral in the middle and bends outwards at opposite rims', () => {
    expect(rimOffset(100, 30, 200, 60)).toEqual([128, 128]);
    const [left] = rimOffset(0, 30, 200, 60);
    const [right] = rimOffset(199, 30, 200, 60);
    expect(left).toBeGreaterThan(200);
    expect(right).toBeLessThan(60);
  });
});
