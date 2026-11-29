import { describe, expect, it } from 'vitest';
import { MouthEnvelope } from './mouthEnvelope';

const RATE = 24000;
function tone(seconds: number, amplitude: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i += 1) out[i] = amplitude * Math.sin((2 * Math.PI * 180 * i) / RATE);
  return out;
}
function join(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

describe('mouth envelope', () => {
  it('opens with the sound and closes in the pause, on the audio clock', () => {
    const envelope = new MouthEnvelope();
    // 200 ms of speech, 400 ms of silence, 200 ms of speech, audible from t = 10 s.
    envelope.add(10, join(tone(0.2, 0.3), new Float32Array(RATE * 0.4), tone(0.2, 0.3)), RATE);
    expect(envelope.level(9.9)).toBe(0);
    expect(envelope.level(10.1)).toBeGreaterThan(0.8);
    expect(envelope.level(10.55)).toBeLessThan(0.1);
    expect(envelope.level(10.7)).toBeGreaterThan(0.8);
    expect(envelope.level(10.9)).toBe(0);
  });

  it('reaches an open mouth within 30 ms of a syllable starting', () => {
    const envelope = new MouthEnvelope();
    envelope.add(0, join(new Float32Array(RATE * 0.1), tone(0.2, 0.3)), RATE);
    expect(envelope.level(0.09)).toBeLessThan(0.05);
    expect(envelope.level(0.13)).toBeGreaterThan(0.6);
  });

  it('is relative to the voice: a quiet voice opens the mouth as far as a loud one', () => {
    const quiet = new MouthEnvelope();
    quiet.add(0, tone(0.3, 0.06), RATE);
    const loud = new MouthEnvelope();
    loud.add(0, tone(0.3, 0.6), RATE);
    expect(quiet.level(0.2)).toBeGreaterThan(0.8);
    expect(Math.abs(quiet.level(0.2) - loud.level(0.2))).toBeLessThan(0.1);
  });

  it('joins consecutive pieces and treats a gap between pieces as silence', () => {
    const envelope = new MouthEnvelope();
    envelope.add(0, tone(0.06, 0.3), RATE);
    envelope.add(0.06, tone(0.06, 0.3), RATE);
    expect(envelope.level(0.06)).toBeGreaterThan(0.8);
    envelope.add(0.5, tone(0.06, 0.3), RATE);
    expect(envelope.level(0.3)).toBe(0);
    expect(envelope.level(0.53)).toBeGreaterThan(0.5);
    expect(envelope.activeAt(0.55)).toBe(true);
    expect(envelope.activeAt(0.7)).toBe(false);
  });

  it('stays open across the short dip between two syllables', () => {
    const envelope = new MouthEnvelope();
    envelope.add(0, join(tone(0.15, 0.3), new Float32Array(RATE * 0.04), tone(0.15, 0.3)), RATE);
    expect(envelope.level(0.17)).toBeGreaterThan(0.6);
  });

  it('forgets queued audio when cleared', () => {
    const envelope = new MouthEnvelope();
    envelope.add(0, tone(0.3, 0.3), RATE);
    envelope.clear();
    expect(envelope.level(0.1)).toBe(0);
    expect(envelope.activeAt(0)).toBe(false);
  });
});
