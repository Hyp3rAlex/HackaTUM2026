import { describe, expect, it } from 'vitest';
import { instructorHref, parseRoute, reviewHref, setupHref } from './useHashRoute';

describe('routes', () => {
  it('maps the student workspace', () => {
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute('#/')).toEqual({ name: 'home' });
    expect(parseRoute('#/cases')).toEqual({ name: 'cases' });
    expect(parseRoute('#/practice')).toEqual({ name: 'setup', purpose: 'practice', caseId: undefined, personaId: undefined });
    expect(parseRoute('#/exam?case=chest-pain-01')).toMatchObject({ name: 'setup', purpose: 'exam', caseId: 'chest-pain-01' });
    expect(parseRoute('#/progress')).toEqual({ name: 'progress' });
    expect(parseRoute('#/progress/abc-123')).toEqual({ name: 'review', recordId: 'abc-123' });
    expect(parseRoute('#/nonsense')).toEqual({ name: 'home' });
  });

  it('maps the instructor workspace and keeps the existing links working', () => {
    expect(parseRoute('#/instructor')).toEqual({ name: 'exams' });
    expect(parseRoute('#/instructor/exams')).toEqual({ name: 'exams' });
    expect(parseRoute('#/instructor/exams/')).toEqual({ name: 'exams' });
    expect(parseRoute('#/instructor/history')).toEqual({ name: 'runs' });
    expect(parseRoute('#/instructor/5f2c')).toEqual({ name: 'instructor', sessionId: '5f2c' });
    expect(parseRoute('#/instructor/%E0%A4%A')).toEqual({ name: 'home' });
  });

  it('builds links that parse back to the same route', () => {
    expect(parseRoute(setupHref('practice', 'case 1', 'anxious'))).toEqual({ name: 'setup', purpose: 'practice', caseId: 'case 1', personaId: 'anxious' });
    expect(setupHref('exam')).toBe('#/exam');
    expect(parseRoute(reviewHref('a/b'))).toEqual({ name: 'review', recordId: 'a/b' });
    expect(parseRoute(instructorHref('x y'))).toEqual({ name: 'instructor', sessionId: 'x y' });
  });
});
