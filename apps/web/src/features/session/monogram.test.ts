import { describe, expect, it } from 'vitest';
import { initials } from './monogram';

describe('case monogram', () => {
  it('takes the first and last initial', () => {
    expect(initials('Elena Ruiz')).toBe('ER');
    expect(initials('  maria del carmen lopez ')).toBe('ML');
    expect(initials('Cher')).toBe('C');
    expect(initials('')).toBe('?');
  });
});
