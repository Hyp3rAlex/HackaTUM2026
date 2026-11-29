/**
 * How far the mouth should be open at a given moment of the patient's speech, read from the audio
 * itself. Pure, no browser APIs.
 *
 * The provider holds every piece of audio before it is played, so the loudness of each moment is
 * known ahead of time. The viseme detector says WHICH mouth shape fits a sound, but it needs a few
 * dozen milliseconds of audio to decide and then eases the shape in. Loudness has no such delay: the
 * jaw opens when a phrase starts and closes when the voice pauses, on the audio clock.
 */

const HOP_S = 0.01;
/** Relative loudness (dB below the running peak) at which the mouth is shut / fully open. */
const FLOOR_DB = -30;
const FULL_DB = -7;
const MIN_PEAK = 0.03;

interface Point {
  /** Audio-context time of the middle of the hop. */
  time: number;
  level: number;
}

export class MouthEnvelope {
  private points: Point[] = [];
  private first = 0;
  private peak = MIN_PEAK;
  private smoothed = 0;

  /** Add audio that will be audible from `startTime` (audio-context seconds). */
  add(startTime: number, samples: Float32Array, sampleRate: number): void {
    const hop = Math.max(1, Math.round(sampleRate * HOP_S));
    for (let offset = 0; offset < samples.length; offset += hop) {
      const end = Math.min(samples.length, offset + hop);
      let sum = 0;
      for (let index = offset; index < end; index += 1) sum += (samples[index] ?? 0) ** 2;
      const rms = Math.sqrt(sum / (end - offset));
      this.peak = Math.max(MIN_PEAK, this.peak * 0.9995, rms);
      const relative = 20 * Math.log10(Math.max(rms / this.peak, 1e-4));
      const raw = Math.min(1, Math.max(0, (relative - FLOOR_DB) / (FULL_DB - FLOOR_DB)));
      // Opens with the first syllable and stays open across the short dips between syllables;
      // closes over roughly 150 ms when the voice really pauses. Following every syllable made the
      // whole lower face pump up and down.
      this.smoothed += (raw - this.smoothed) * (raw > this.smoothed ? 0.5 : 0.12);
      const level = this.smoothed;
      this.points.push({ time: startTime + (offset + (end - offset) / 2) / sampleRate, level });
    }
  }

  /** Mouth openness 0..1 at `time`. Times must not go backwards between calls. */
  level(time: number): number {
    const points = this.points;
    while (this.first + 1 < points.length && (points[this.first + 1] as Point).time <= time) this.first += 1;
    if (this.first > 512) {
      points.splice(0, this.first);
      this.first = 0;
    }
    const before = points[this.first];
    const after = points[this.first + 1];
    if (!before || time < before.time - HOP_S) return 0;
    if (!after) return time - before.time > HOP_S ? 0 : before.level;
    // A gap between pieces (the network fell behind) is silence, not a held value.
    if (after.time - before.time > 3 * HOP_S) return time - before.time > HOP_S ? 0 : before.level;
    const share = Math.min(1, Math.max(0, (time - before.time) / (after.time - before.time)));
    return before.level + (after.level - before.level) * share;
  }

  /** True while audio at or after `time` is known. */
  activeAt(time: number): boolean {
    const last = this.points[this.points.length - 1];
    return last !== undefined && last.time + HOP_S >= time;
  }

  /** Forget everything (interrupt, reset, end of speech). The loudness reference is kept. */
  clear(): void {
    this.points = [];
    this.first = 0;
    this.smoothed = 0;
  }
}
