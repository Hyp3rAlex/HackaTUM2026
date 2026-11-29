import { describe, expect, it } from 'vitest';
import { formatCountdown, isNearBottom, timeFraction } from './roomLogic';

describe('consultation studio helpers', () => {
  it('formats the exam countdown', () => {
    expect(formatCountdown(600)).toBe('10:00');
    expect(formatCountdown(61)).toBe('1:01');
    expect(formatCountdown(59.2)).toBe('1:00');
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(-5)).toBe('0:00');
  });

  it('reports the share of time left without leaving 0..1', () => {
    expect(timeFraction(300, 600)).toBe(0.5);
    expect(timeFraction(700, 600)).toBe(1);
    expect(timeFraction(-1, 600)).toBe(0);
    expect(timeFraction(10, 0)).toBe(0);
  });

  it('follows the transcript only while the reader is at the end', () => {
    expect(isNearBottom(560, 400, 1000)).toBe(true);
    expect(isNearBottom(600, 400, 1000)).toBe(true);
    expect(isNearBottom(300, 400, 1000)).toBe(false);
  });
});
