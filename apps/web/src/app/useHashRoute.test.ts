import { describe, expect, it } from 'vitest';
import { parseRoute } from './useHashRoute';

describe('hash routes', () => {
  it('opens the exam list, a session view, or the student app', () => {
    expect(parseRoute('#/instructor/exams')).toEqual({ name: 'exams' });
    expect(parseRoute('#/instructor/abc-123')).toEqual({ name: 'instructor', sessionId: 'abc-123' });
    expect(parseRoute('#/')).toEqual({ name: 'home' });
    expect(parseRoute('')).toEqual({ name: 'home' });
  });
});
