/** Geometry for the small inline-SVG line charts. Values are expected in 0..1. */

export interface ChartBox {
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
}

const clamp01 = (value: number): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);
const round = (value: number): number => Math.round(value * 100) / 100;

/** X position of point `index` out of `count` evenly spaced points. A single point sits at the left. */
export function scaleX(index: number, count: number, box: ChartBox): number {
  const inner = box.width - box.padLeft - box.padRight;
  if (count <= 1) return box.padLeft;
  return round(box.padLeft + (inner * index) / (count - 1));
}

/** Y position of a 0..1 value; 1 is at the top. Out-of-range values are clamped. */
export function scaleY(value: number, box: ChartBox): number {
  const inner = box.height - box.padTop - box.padBottom;
  return round(box.padTop + inner * (1 - clamp01(value)));
}

/** SVG path through all values. Empty string when there is nothing to draw. */
export function linePath(values: readonly number[], box: ChartBox): string {
  return values
    .map((value, index) => `${index === 0 ? 'M' : 'L'}${scaleX(index, values.length, box)} ${scaleY(value, box)}`)
    .join(' ');
}

/** Index of the point closest to an x coordinate (for the hover read-out). */
export function nearestIndex(x: number, count: number, box: ChartBox): number {
  if (count <= 1) return 0;
  const inner = box.width - box.padLeft - box.padRight;
  const ratio = (x - box.padLeft) / inner;
  return Math.min(count - 1, Math.max(0, Math.round(ratio * (count - 1))));
}

/**
 * Move label positions apart so that no two are closer than `minGap`, keeping their order and
 * staying inside [min, max] where possible. Returns positions in the input order.
 */
export function spreadLabels(positions: readonly number[], minGap: number, min: number, max: number): number[] {
  const order = positions.map((position, index) => ({ position, index })).sort((a, b) => a.position - b.position);
  let previous = -Infinity;
  for (const item of order) {
    item.position = Math.max(item.position, min, previous + minGap);
    previous = item.position;
  }
  let following = Infinity;
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const item = order[i];
    if (!item) continue;
    item.position = Math.min(item.position, max, following - minGap);
    following = item.position;
  }
  const result = new Array<number>(positions.length).fill(0);
  for (const item of order) result[item.index] = round(item.position);
  return result;
}

export const formatPercent = (value: number): string => `${Math.round(clamp01(value) * 100)}%`;
