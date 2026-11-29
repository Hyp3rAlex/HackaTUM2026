import type { CameraTarget, ClinicalGesture, ClinicalVisualEvent } from '@vip/shared';

/**
 * Fires the server's clinical visual events (camera view, gesture) on the avatar's REAL playback:
 * an event waits for `speaking_started` / `speaking_ended` of its own segment in its own turn.
 *
 * Rules:
 *  - Events of another turn are ignored; arming a new turn cancels whatever the old one still had.
 *  - What is shown stays until its duration has passed and its segment has been heard to the end.
 *  - `cancel()` (interrupt, reset, end) drops pending events, ends the gesture and gives the view back.
 *  - A view the student chose by hand is never replaced by an automatic one. Choosing "patient"
 *    hands the camera back to automatic focus.
 *  - With automatic focus off (exam, or the student's preference) gestures still play; the camera
 *    only moves when the student moves it.
 */

export interface VisualOutput {
  /** Move the avatar camera. Returns false when the avatar cannot show this view. */
  camera(target: CameraTarget): boolean;
  gesture(gesture: ClinicalGesture, durationMs: number | undefined): boolean;
  stopGesture(): void;
  /** The selected view changed (for the buttons' selected state). */
  viewChanged(view: CameraTarget, manual: boolean): void;
}

/** What is shown is released this long after its segment has been spoken. */
const RELEASE_AFTER_SEGMENT_MS = 500;
/** Upper bound handed to the avatar, should a release ever be missed. */
const MAX_HOLD_MS = 20_000;
/** How long a text-only reply (nothing is spoken) keeps showing something without a duration. */
const TEXT_ONLY_HOLD_MS = 4000;

type Timer = ReturnType<typeof setTimeout>;

/** Something being shown: released once its duration has passed AND its segment was heard to the end. */
interface Hold {
  segmentIndex: number;
  minElapsed: boolean;
  segmentEnded: boolean;
  gesture: boolean;
  /** The view to go back to; null when the view is not ours to give back. */
  previous: CameraTarget | null;
}

export class VisualScheduler {
  private armed: { turnId: string; events: ClinicalVisualEvent[] } | null = null;
  private readonly timers = new Set<Timer>();
  private hold: Hold | null = null;
  private view: CameraTarget = 'patient';
  private manual = false;
  private autoFocus = true;

  constructor(private readonly out: VisualOutput) {}

  get currentView(): CameraTarget {
    return this.view;
  }

  setAutoFocus(on: boolean): void {
    this.autoFocus = on;
    if (!on) this.returnView();
  }

  /** The student picked a view. No server involved, nothing recorded. */
  selectManually(target: CameraTarget): boolean {
    if (!this.out.camera(target)) return false;
    // An automatic view that was being held must not pull the camera back later.
    if (this.hold) this.hold.previous = null;
    this.view = target;
    this.manual = target !== 'patient';
    this.out.viewChanged(this.view, this.manual);
    return true;
  }

  /** A new reply is about to be played: its events replace anything still pending. */
  arm(turnId: string, events: readonly ClinicalVisualEvent[]): void {
    this.cancel();
    const own = events.filter((event) => event.turnId === turnId);
    this.armed = own.length > 0 ? { turnId, events: own } : null;
  }

  /** The avatar started or finished speaking a segment of `turnId`. */
  segment(turnId: string, segmentIndex: number, trigger: ClinicalVisualEvent['trigger']): void {
    const armed = this.armed;
    if (!armed || armed.turnId !== turnId) return;
    for (const event of armed.events) {
      if (event.segmentIndex !== segmentIndex || event.trigger !== trigger) continue;
      this.after(event.offsetMs ?? 0, () => this.fire(event, false));
    }
    armed.events = armed.events.filter((event) => !(event.segmentIndex === segmentIndex && event.trigger === trigger));
    if (trigger === 'segment-end') {
      this.after(RELEASE_AFTER_SEGMENT_MS, () => {
        const hold = this.hold;
        if (!hold || hold.segmentIndex !== segmentIndex) return;
        hold.segmentEnded = true;
        this.release(hold);
      });
    }
  }

  /** The reply is shown as text only: there is no playback to wait for. */
  showAll(turnId: string): void {
    const armed = this.armed;
    if (!armed || armed.turnId !== turnId) return;
    const events = armed.events;
    armed.events = [];
    for (const event of events) this.fire({ ...event, durationMs: event.durationMs ?? TEXT_ONLY_HOLD_MS }, true);
  }

  /** Drop everything pending, end the gesture, give an automatic view back. */
  cancel(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.armed = null;
    if (this.hold?.gesture) this.out.stopGesture();
    this.returnView();
    this.hold = null;
  }

  /** Forget everything without touching the avatar (it is being reset, replaced or disposed). */
  forget(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.armed = null;
    this.hold = null;
    this.view = 'patient';
    this.manual = false;
  }

  private fire(event: ClinicalVisualEvent, segmentEnded: boolean): void {
    let gesture = false;
    if (event.gesture === 'rest') {
      this.out.stopGesture();
      if (this.hold) this.hold.gesture = false;
    } else if (event.gesture) {
      gesture = this.out.gesture(event.gesture, MAX_HOLD_MS);
    }

    // A hand-picked view stays; so does everything when automatic focus is off.
    let previous: CameraTarget | null = null;
    if (event.camera && this.autoFocus && !this.manual && event.camera !== this.view) {
      const back = this.hold?.previous ?? this.view;
      if (this.out.camera(event.camera)) {
        this.view = event.camera;
        this.out.viewChanged(this.view, false);
        if (event.returnToPreviousView && event.camera !== 'patient') previous = back;
        else if (this.hold) this.hold.previous = null;
      }
    }
    if (!gesture && previous === null) return;

    const hold: Hold = { segmentIndex: event.segmentIndex, minElapsed: false, segmentEnded, gesture, previous };
    this.hold = hold;
    this.after(event.durationMs ?? 0, () => {
      hold.minElapsed = true;
      this.release(hold);
    });
  }

  private release(hold: Hold): void {
    if (this.hold !== hold || !hold.minElapsed || !hold.segmentEnded) return;
    if (hold.gesture) this.out.stopGesture();
    this.returnView();
    this.hold = null;
  }

  private returnView(): void {
    const previous = this.hold?.previous;
    if (this.hold) this.hold.previous = null;
    if (!previous || this.manual) return;
    if (this.out.camera(previous)) {
      this.view = previous;
      this.out.viewChanged(this.view, false);
    }
  }

  private after(ms: number, run: () => void): void {
    if (ms <= 0) {
      run();
      return;
    }
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
  }
}
