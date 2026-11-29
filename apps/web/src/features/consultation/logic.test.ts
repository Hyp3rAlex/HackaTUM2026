import { describe, expect, it } from 'vitest';
import { chooseDelivery, countHeardSegments, createTokenGuard, normaliseUtterance } from './logic';

describe('countHeardSegments', () => {
  it('counts the unbroken prefix of completed segments', () => {
    expect(countHeardSegments([])).toBe(0);
    expect(countHeardSegments([true, true, true])).toBe(3);
    expect(countHeardSegments([true, false, true])).toBe(1);
    expect(countHeardSegments([false, true])).toBe(0);
  });
});

describe('createTokenGuard', () => {
  it('invalidates older tokens when a new one is issued', () => {
    const guard = createTokenGuard();
    const first = guard.next();
    expect(guard.isCurrent(first)).toBe(true);
    const second = guard.next();
    expect(second).toBeGreaterThan(first);
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
    expect(guard.current()).toBe(second);
  });
});

describe('chooseDelivery', () => {
  const base = { voiceReplies: true, lastTurnAudioAvailable: null, healthLocalTts: false, audioFailed: false };
  it('uses text when voice replies are off or audio failed', () => {
    expect(chooseDelivery({ ...base, voiceReplies: false, healthLocalTts: true })).toBe('text');
    expect(chooseDelivery({ ...base, healthLocalTts: true, audioFailed: true })).toBe('text');
  });
  it('uses audio when the last turn had audio or the server reports local TTS', () => {
    expect(chooseDelivery({ ...base, lastTurnAudioAvailable: true })).toBe('audio');
    expect(chooseDelivery({ ...base, healthLocalTts: true })).toBe('audio');
    expect(chooseDelivery({ ...base, lastTurnAudioAvailable: false })).toBe('text');
  });
});

describe('normaliseUtterance', () => {
  it('trims, collapses whitespace and caps the length', () => {
    expect(normaliseUtterance('   ', 10)).toBeNull();
    expect(normaliseUtterance('  hello \n there ', 50)).toBe('hello there');
    expect(normaliseUtterance('abcdefghij', 4)).toBe('abcd');
  });
});
