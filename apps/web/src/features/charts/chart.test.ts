import { describe, expect, it } from 'vitest';
import { formatPercent, linePath, nearestIndex, scaleX, scaleY, spreadLabels } from './chart';

const box = { width: 120, height: 70, padLeft: 10, padRight: 10, padTop: 10, padBottom: 10 };

describe('chart geometry', () => {
  it('maps 0..1 values onto the plot area with 1 at the top', () => {
    expect(scaleY(1, box)).toBe(10);
    expect(scaleY(0, box)).toBe(60);
    expect(scaleY(0.5, box)).toBe(35);
    expect(scaleY(7, box)).toBe(10);
    expect(scaleY(Number.NaN, box)).toBe(60);
  });

  it('spaces points evenly and survives a single point', () => {
    expect(scaleX(0, 3, box)).toBe(10);
    expect(scaleX(1, 3, box)).toBe(60);
    expect(scaleX(2, 3, box)).toBe(110);
    expect(scaleX(0, 1, box)).toBe(10);
  });

  it('builds an SVG path', () => {
    expect(linePath([], box)).toBe('');
    expect(linePath([0, 1, 0.5], box)).toBe('M10 60 L60 10 L110 35');
  });

  it('finds the nearest point for a cursor position', () => {
    expect(nearestIndex(-50, 3, box)).toBe(0);
    expect(nearestIndex(58, 3, box)).toBe(1);
    expect(nearestIndex(500, 3, box)).toBe(2);
    expect(nearestIndex(40, 1, box)).toBe(0);
  });

  it('separates overlapping labels without changing their order', () => {
    const spread = spreadLabels([30, 31, 32], 10, 0, 100);
    expect(spread[1]! - spread[0]!).toBeGreaterThanOrEqual(10);
    expect(spread[2]! - spread[1]!).toBeGreaterThanOrEqual(10);
    expect(spreadLabels([98, 99], 10, 0, 100)).toEqual([90, 100]);
    expect(spreadLabels([50, 10], 10, 0, 100)).toEqual([50, 10]);
  });

  it('formats percentages', () => {
    expect(formatPercent(0.456)).toBe('46%');
    expect(formatPercent(2)).toBe('100%');
  });
});
