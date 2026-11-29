import { describe, expect, it } from 'vitest';
import { MONOGRAM_TINTS, initials, tintIndex } from './monogram';

describe('case monogram', () => {
  it('takes the first and last initial', () => {
    expect(initials('Elena Ruiz')).toBe('ER');
    expect(initials('  maria del carmen lopez ')).toBe('ML');
    expect(initials('Cher')).toBe('C');
    expect(initials('')).toBe('?');
  });

  it('gives the same case the same tint, within range', () => {
    expect(tintIndex('chest-pain-01')).toBe(tintIndex('chest-pain-01'));
    for (const id of ['chest-pain-01', 'headache-primock-06', '', 'x']) {
      expect(tintIndex(id)).toBeGreaterThanOrEqual(0);
      expect(tintIndex(id)).toBeLessThan(MONOGRAM_TINTS);
    }
  });
});
