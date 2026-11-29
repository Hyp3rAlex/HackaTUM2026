import type { TalkingHead } from '@met4citizen/talkinghead';
import type { CameraTarget, ClinicalGesture } from '@vip/shared';

/**
 * Clinical Lens: camera views and examination gestures for the TalkingHead avatar.
 *
 * Camera. Every view is derived from the world positions of the loaded model's own bones, so it
 * fits any avatar with the usual bone names. The camera stays in front of the avatar on a straight
 * line (it never orbits and never comes closer than MIN_DISTANCE), and moves with an eased
 * transition. TalkingHead's own camera animation is switched off while a view is active, and the
 * view is written every frame, so a resize or a `setView` call cannot undo it.
 *
 * Gestures. Arm gestures are solved with TalkingHead's own IK (`ikSolve`) against a point next to
 * the model's head or chest, turned into a gesture template and played with `playGesture`. That is
 * TalkingHead's override layer on top of the idle pose: it blends in, touches only the bones named
 * in the template, and `stopGesture` blends back to the pose, so nothing accumulates.
 *
 * No audio is touched here.
 */

type Three = typeof import('three');
type Vector3 = InstanceType<Three['Vector3']>;
type Quaternion = InstanceType<Three['Quaternion']>;
type Object3D = InstanceType<Three['Object3D']>;
type PerspectiveCamera = InstanceType<Three['PerspectiveCamera']>;

/** The parts of TalkingHead v1.8.2 used here that its typings do not declare. */
interface HeadInternals {
  camera: PerspectiveCamera;
  controls: { target: Vector3; minDistance: number; update(): void };
  cameraClock: number | null;
  cameraEnd?: Vector3;
  controlsEnd?: Vector3;
  armature: Object3D;
  ikMesh: Object3D;
  gesture: Record<string, unknown> | null;
  gestureTemplates: Record<string, Record<string, { x: number; y: number; z: number; w?: number }>>;
  ikSolve(ik: IkSetup, target: Vector3 | null, relative?: boolean, d?: number | null): void;
  playGesture(name: string, durationSec?: number, mirror?: boolean, transitionMs?: number): void;
  stopGesture(transitionMs?: number): void;
  setFixedValue(name: string, value: number | null, ms?: number | null): void;
  setValue(name: string, value: number, ms?: number | null): void;
}

interface IkLink {
  link: string;
  minx?: number;
  maxx?: number;
  miny?: number;
  maxy?: number;
  minz?: number;
  maxz?: number;
  bone?: { quaternion: Quaternion };
}
interface IkSetup {
  iterations: number;
  root: string;
  effector: string;
  links: IkLink[];
}

interface CameraPose {
  position: Vector3;
  target: Vector3;
}

export const LOCAL_CAMERA_TARGETS: readonly CameraTarget[] = [
  'patient',
  'upper-body',
  'full-body',
  'face',
  'eyes',
  'mouth',
  'neck',
  'chest',
  'abdomen',
  'left-hand',
  'right-hand',
  'hands',
];

export const LOCAL_GESTURES: readonly ClinicalGesture[] = [
  'rest',
  'touch-head-left',
  'touch-head-right',
  'present-left-hand',
  'present-right-hand',
  'present-hands',
  'open-mouth',
  'turn-head-left',
  'turn-head-right',
  'nod',
  'head-shake',
];

const DEFAULT_CAMERA_MS = 550;
const DEFAULT_GESTURE_MS = 4000;
/** Closest the camera comes to its target, in metres. The avatar is never inside the near plane. */
const MIN_DISTANCE = 0.75;
/**
 * Time constant with which a view tracks its bones, in ms. Every view but `patient` follows the
 * model: the idle animation shifts the body's weight now and then, which moves the head by several
 * centimetres, and a raised hand is not where the resting hand was.
 */
const FOLLOW_MS = 450;
const BLEND_MS = 650;
const GESTURE_NAME = 'vip-clinical';

type Side = 'Left' | 'Right';

/** Shapes of the arm gestures, in metres relative to the model's own head or chest. */
export const LENS_TUNING = {
  /** Fingertips: sideways from the middle of the eyes, up from eye level, back from the eyes. */
  temple: { out: 0.085, up: 0.035, back: 0.07 },
  /** Wrist relative to the fingertips: outwards, down, forwards; and the hand's length. */
  templeWrist: { out: 0.5, down: 0.8, forward: 0.33, length: 0.165 },
  /** Wrist of a presented hand relative to the upper chest: sideways, up, forwards. */
  present: { out: 0.17, up: -0.02, forward: 0.3 },
  /** Finger curl (radians per joint) for a relaxed hand and an open, presented hand. */
  curl: { relaxed: [0.25, 0.4, 0.25], open: [0.05, 0.08, 0.05] },
  headTurn: 0.55,
  /** Peak of a nod and of a head shake, in the avatar's head-rotation units. */
  nod: 0.16,
  headShake: 0.2,
  jawOpen: 0.6,
};

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

export class ClinicalLens {
  private readonly h: HeadInternals;
  private readonly home: CameraPose | null;
  private active: CameraTarget | null = null;
  private from: CameraPose | null = null;
  private current: CameraPose | null = null;
  private progress = 1;
  private durationMs = DEFAULT_CAMERA_MS;

  private gestureTimer: ReturnType<typeof setTimeout> | null = null;
  private fixedMorphs: string[] = [];
  private mouthOpen = false;
  /** A nod or head shake in progress: a short, damped swing of the head around its resting value. */
  private swing: { morph: 'headRotateX' | 'headRotateY'; rest: number; amplitude: number; cycles: number; elapsedMs: number; durationMs: number } | null = null;

  constructor(
    head: TalkingHead,
    private readonly three: Three,
    /** True while patient speech is audible; the mouth then belongs to the lip-sync. */
    private readonly isSpeaking: () => boolean,
  ) {
    this.h = head as unknown as HeadInternals;
    // The consultation framing chosen at start-up (see LocalAvatarProvider.cameraAtEyeLevel).
    this.home =
      this.h.cameraEnd && this.h.controlsEnd ? { position: this.h.cameraEnd.clone(), target: this.h.controlsEnd.clone() } : null;
    // TalkingHead's orbit controls refuse to come closer than 2 m; close-ups need less.
    this.h.controls.minDistance = MIN_DISTANCE * 0.8;
  }

  // ---- camera ----------------------------------------------------------------------------------

  get cameraTarget(): CameraTarget {
    return this.active ?? 'patient';
  }

  setCameraTarget(target: CameraTarget, durationMs = DEFAULT_CAMERA_MS): boolean {
    const goal = this.goalFor(target);
    if (!goal) return false;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.from = { position: this.h.camera.position.clone(), target: this.h.controls.target.clone() };
    this.current = { position: this.from.position.clone(), target: this.from.target.clone() };
    this.durationMs = reduced ? 0 : Math.max(0, durationMs);
    this.progress = this.durationMs === 0 ? 1 : 0;
    this.active = target;
    return true;
  }

  /** Called once per rendered frame, before TalkingHead moves its camera. */
  update(dtMs: number): void {
    if (this.mouthOpen && this.isSpeaking()) this.releaseMouth();
    this.advanceSwing(dtMs);
    const target = this.active;
    if (!target || !this.current || !this.from) return;
    // Ours now: keep TalkingHead's own camera animation from running.
    if (this.h.cameraClock !== null && this.h.cameraClock < 1000) this.h.cameraClock = 1000;

    // Recomputed every frame: it follows the bones and a resized stage (the aspect ratio).
    const goal = this.goalFor(target);
    if (!goal) return;

    if (this.progress < 1) {
      this.progress = Math.min(1, this.progress + dtMs / this.durationMs);
      const k = easeInOut(this.progress);
      this.current.position.lerpVectors(this.from.position, goal.position, k);
      this.current.target.lerpVectors(this.from.target, goal.target, k);
    } else if (target !== 'patient') {
      const k = 1 - Math.exp(-dtMs / FOLLOW_MS);
      this.current.position.lerp(goal.position, k);
      this.current.target.lerp(goal.target, k);
    } else {
      this.current.position.copy(goal.position);
      this.current.target.copy(goal.target);
    }
    this.h.camera.position.copy(this.current.position);
    this.h.controls.target.copy(this.current.target);
    this.h.controls.update();
  }

  private bone(name: string): Vector3 | null {
    const object = this.h.armature.getObjectByName(name);
    return object ? object.getWorldPosition(new this.three.Vector3()) : null;
  }

  /** Where the camera has to be to show `target`, or null when the model lacks the bones for it. */
  private goalFor(target: CameraTarget): CameraPose | null {
    const V = this.three.Vector3;
    if (target === 'patient' && this.home) return this.home;

    const head = this.bone('Head');
    const top = this.bone('HeadTop_End');
    const hips = this.bone('Hips');
    if (!head || !hips) return null;
    const crownY = top ? top.y : head.y + 0.2;
    const leftEye = this.bone('LeftEye');
    const rightEye = this.bone('RightEye');
    const eyes = leftEye && rightEye ? leftEye.clone().add(rightEye).multiplyScalar(0.5) : new V(head.x, head.y + (crownY - head.y) * 0.45, head.z + 0.08);
    const headHeight = Math.max(0.16, crownY - head.y);
    const mid = (a: Vector3, b: Vector3) => a.clone().add(b).multiplyScalar(0.5);
    const hand = (side: Side): Vector3 | null => {
      const wrist = this.bone(`${side}Hand`);
      const knuckle = this.bone(`${side}HandMiddle1`);
      return wrist && knuckle ? mid(wrist, knuckle).add(knuckle).multiplyScalar(0.5) : wrist;
    };

    let centre: Vector3;
    let height: number;
    let width: number;
    switch (target) {
      case 'patient':
      case 'upper-body': {
        const low = hips.y - 0.02;
        const high = crownY + 0.1;
        centre = new V(hips.x, (low + high) / 2, 0);
        height = high - low;
        width = 0.8;
        break;
      }
      case 'full-body': {
        const high = crownY + 0.1;
        centre = new V(hips.x, (high - 0.03) / 2, 0);
        height = high + 0.03;
        width = 0.9;
        break;
      }
      case 'face':
        // The head bone sits at mouth level; the face is centred on the eyes.
        centre = new V(eyes.x, eyes.y - headHeight * 0.02, eyes.z);
        height = headHeight * 1.5;
        width = headHeight * 1.1;
        break;
      case 'eyes':
        centre = eyes.clone();
        height = headHeight * 0.36;
        width = headHeight * 0.52;
        break;
      case 'mouth':
        centre = new V(eyes.x, eyes.y - (crownY - eyes.y) * 0.7, eyes.z);
        height = headHeight * 0.36;
        width = headHeight * 0.5;
        break;
      case 'neck': {
        const neck = this.bone('Neck') ?? head;
        centre = new V(neck.x, neck.y - headHeight * 0.2, head.z);
        height = headHeight * 0.9;
        width = headHeight * 1.0;
        break;
      }
      case 'chest': {
        const chest = this.bone('Spine2') ?? this.bone('Spine1');
        if (!chest) return null;
        centre = new V(chest.x, chest.y - 0.04, chest.z);
        height = 0.46;
        width = 0.46;
        break;
      }
      case 'abdomen': {
        const spine = this.bone('Spine1') ?? this.bone('Spine');
        if (!spine) return null;
        centre = new V(hips.x, (hips.y + spine.y) / 2, hips.z);
        height = 0.46;
        width = 0.46;
        break;
      }
      case 'left-hand':
      case 'right-hand': {
        const point = hand(target === 'left-hand' ? 'Left' : 'Right');
        if (!point) return null;
        centre = point;
        height = 0.34;
        width = 0.34;
        break;
      }
      case 'hands': {
        const left = hand('Left');
        const right = hand('Right');
        if (!left || !right) return null;
        centre = mid(left, right);
        height = Math.abs(left.y - right.y) + 0.36;
        width = Math.abs(left.x - right.x) + 0.36;
        break;
      }
    }

    const half = Math.tan((this.h.camera.fov * Math.PI) / 360);
    const aspect = this.h.camera.aspect > 0 ? this.h.camera.aspect : 1;
    const distance = Math.max(MIN_DISTANCE, height / (2 * half), width / (2 * half * aspect));
    // Straight in front of the region, never beside or behind the avatar.
    return { target: centre, position: new V(centre.x, centre.y, Math.max(centre.z, 0) + distance) };
  }

  // ---- gestures --------------------------------------------------------------------------------

  playGesture(gesture: ClinicalGesture, durationMs = DEFAULT_GESTURE_MS): boolean {
    if (!LOCAL_GESTURES.includes(gesture)) return false;
    const hold = Math.max(600, durationMs);
    try {
      // Whatever was shown before goes back to rest first, so two gestures never add up.
      this.stopGesture();
      switch (gesture) {
        case 'rest':
          return true;
        case 'touch-head-left':
        case 'touch-head-right': {
          const pose = this.touchHead(gesture === 'touch-head-left' ? 'Left' : 'Right');
          if (!pose) return false;
          this.playTemplate(pose, hold);
          return true;
        }
        case 'present-left-hand':
        case 'present-right-hand':
        case 'present-hands': {
          const sides: Side[] = gesture === 'present-hands' ? ['Left', 'Right'] : [gesture === 'present-left-hand' ? 'Left' : 'Right'];
          const pose: GesturePose = {};
          for (const side of sides) {
            const part = this.presentHand(side);
            if (!part) return false;
            Object.assign(pose, part);
          }
          this.playTemplate(pose, hold);
          return true;
        }
        case 'open-mouth':
          // During speech the mouth belongs to the lip-sync.
          if (this.isSpeaking()) return false;
          this.fix('jawOpen', LENS_TUNING.jawOpen);
          this.fix('mouthOpen', LENS_TUNING.jawOpen * 0.6);
          this.mouthOpen = true;
          break;
        case 'turn-head-left':
        case 'turn-head-right':
          // Positive headRotateY turns the face towards the patient's left.
          this.fix('headRotateY', gesture === 'turn-head-left' ? LENS_TUNING.headTurn : -LENS_TUNING.headTurn);
          break;
        case 'nod':
          // Two small dips of the chin. TalkingHead's own "yes" and "no" are too faint to read at
          // consultation distance and are overridden by its eye-contact head turn.
          this.startSwing('headRotateX', LENS_TUNING.nod, 2, Math.min(1500, hold));
          return true;
        case 'head-shake':
          this.startSwing('headRotateY', LENS_TUNING.headShake, 2, Math.min(1500, hold));
          return true;
      }
      this.gestureTimer = setTimeout(() => this.stopGesture(), hold);
      return true;
    } catch (error) {
      console.warn('[avatar] clinical gesture failed', error);
      this.stopGesture();
      return false;
    }
  }

  /** Back to the resting pose: arms to the idle pose, head and mouth released. */
  stopGesture(transitionMs = BLEND_MS): void {
    if (this.gestureTimer) clearTimeout(this.gestureTimer);
    this.gestureTimer = null;
    for (const name of this.fixedMorphs) this.release(name);
    this.fixedMorphs = [];
    this.mouthOpen = false;
    this.endSwing();
    try {
      this.h.stopGesture(transitionMs);
    } catch {
      /* nothing was playing */
    }
  }

  reset(): void {
    this.stopGesture();
    if (this.active) this.setCameraTarget('patient', 0);
  }

  dispose(): void {
    if (this.gestureTimer) clearTimeout(this.gestureTimer);
    this.gestureTimer = null;
    this.active = null;
  }

  private startSwing(morph: 'headRotateX' | 'headRotateY', amplitude: number, cycles: number, durationMs: number): void {
    const baseline = (this.h as unknown as { getBaselineValue?: (name: string) => number | undefined }).getBaselineValue?.(morph);
    this.swing = { morph, rest: typeof baseline === 'number' ? baseline : 0, amplitude, cycles, elapsedMs: 0, durationMs: Math.max(400, durationMs) };
  }

  private advanceSwing(dtMs: number): void {
    const swing = this.swing;
    if (!swing) return;
    swing.elapsedMs += dtMs;
    const t = swing.elapsedMs / swing.durationMs;
    if (t >= 1) {
      this.endSwing();
      return;
    }
    // Starts and ends at rest; each swing is a little smaller than the one before.
    const envelope = Math.sin(Math.PI * t) * (1 - 0.35 * t);
    // A real-time value is applied as it is; a fixed value would be eased by TalkingHead and the
    // swing would be flattened to almost nothing.
    this.setRealtime(swing.morph, swing.rest + swing.amplitude * envelope * Math.sin(2 * Math.PI * swing.cycles * t));
  }

  private endSwing(): void {
    const swing = this.swing;
    if (!swing) return;
    this.swing = null;
    this.setRealtime(swing.morph, null);
  }

  private setRealtime(morph: string, value: number | null): void {
    const target = (this.h as unknown as { mtAvatar: Record<string, { realtime: number | null; needsUpdate: boolean } | undefined> }).mtAvatar[morph];
    if (!target) return;
    target.realtime = value;
    target.needsUpdate = true;
  }

  private fix(name: string, value: number): void {
    this.h.setFixedValue(name, value);
    this.fixedMorphs.push(name);
  }

  /** Let go of a held value and ease it back to rest; the idle animations take over after that. */
  private release(name: string): void {
    this.h.setFixedValue(name, null);
    this.h.setValue(name, 0, 1500);
  }

  private releaseMouth(): void {
    for (const name of ['jawOpen', 'mouthOpen']) {
      if (this.fixedMorphs.includes(name)) this.release(name);
    }
    this.fixedMorphs = this.fixedMorphs.filter((name) => name !== 'jawOpen' && name !== 'mouthOpen');
    this.mouthOpen = false;
  }

  private playTemplate(pose: GesturePose, holdMs: number): void {
    this.h.gestureTemplates[GESTURE_NAME] = pose;
    // TalkingHead ends the gesture itself after the hold and blends back to the idle pose.
    this.h.playGesture(GESTURE_NAME, holdMs / 1000, false, BLEND_MS);
  }

  /** Fingertips resting on the side of the head, hand coming up from below and in front. */
  private touchHead(side: Side): GesturePose | null {
    const V = this.three.Vector3;
    const sign = side === 'Left' ? 1 : -1;
    const leftEye = this.bone('LeftEye');
    const rightEye = this.bone('RightEye');
    const head = this.bone('Head');
    if (!head) return null;
    const eyes = leftEye && rightEye ? leftEye.clone().add(rightEye).multiplyScalar(0.5) : new V(head.x, head.y + 0.09, head.z + 0.08);
    const { temple, templeWrist } = LENS_TUNING;
    const tips = new V(eyes.x + sign * temple.out, eyes.y + temple.up, eyes.z - temple.back);
    const away = new V(sign * templeWrist.out, -templeWrist.down, templeWrist.forward).normalize();
    const wrist = tips.clone().addScaledVector(away, templeWrist.length);
    const fingers = tips.clone().sub(wrist).normalize();
    // Palm towards the head.
    return this.armPose(side, wrist, fingers, new V(-sign, 0, -0.2), LENS_TUNING.curl.relaxed);
  }

  /** An open hand held up in front of the chest, palm to the camera, fingers up. */
  private presentHand(side: Side): GesturePose | null {
    const V = this.three.Vector3;
    const sign = side === 'Left' ? 1 : -1;
    const chest = this.bone('Spine2') ?? this.bone('Spine1');
    if (!chest) return null;
    const { present } = LENS_TUNING;
    const wrist = new V(chest.x + sign * present.out, chest.y + present.up, chest.z + present.forward);
    return this.armPose(side, wrist, new V(sign * 0.1, 1, 0.15).normalize(), new V(0, 0, 1), LENS_TUNING.curl.open);
  }

  /**
   * Arm and hand rotations that put the wrist at `wrist` (world), the fingers along `fingers` and
   * the palm towards `palm`. The arm is solved by TalkingHead's IK; the hand is then turned with
   * the model's own bone offsets, so no model-specific angles are needed.
   */
  private armPose(side: Side, wrist: Vector3, fingers: Vector3, palm: Vector3, curl: readonly number[]): GesturePose | null {
    const { Quaternion: Q, Vector3: V } = this.three;
    const mirror = side === 'Right';
    const ik: IkSetup = {
      iterations: 40,
      root: `${side}Shoulder`,
      effector: `${side}Hand`,
      links: [
        mirror
          ? { link: `${side}ForeArm`, minx: -0.5, maxx: 1.5, miny: -1.5, maxy: 1.5, minz: -3, maxz: 0.5 }
          : { link: `${side}ForeArm`, minx: -0.5, maxx: 1.5, miny: -1.5, maxy: 1.5, minz: -0.5, maxz: 3 },
        mirror ? { link: `${side}Arm`, minx: -1.5, maxx: 1.5, minz: -3, maxz: 1 } : { link: `${side}Arm`, minx: -1.5, maxx: 1.5, minz: -1, maxz: 3 },
      ],
    };
    this.h.ikSolve(ik, wrist.clone(), false, null);
    const pose: GesturePose = {};
    for (const link of ik.links) {
      const q = link.bone?.quaternion;
      if (!q) return null;
      pose[`${link.link}.quaternion`] = { x: q.x, y: q.y, z: q.z, w: q.w };
    }

    // The hand: fingers along `fingers`, then rolled about the fingers so the palm faces `palm`.
    const handName = `${side}Hand`;
    const foreArm = this.h.ikMesh.getObjectByName(`${side}ForeArm`);
    const offset = (name: string) => this.h.armature.getObjectByName(name)?.position.clone() ?? null;
    const middle = offset(`${side}HandMiddle1`);
    const index = offset(`${side}HandIndex1`);
    const pinky = offset(`${side}HandPinky1`);
    if (foreArm && middle) {
      foreArm.updateWorldMatrix(true, false);
      const parent = foreArm.getWorldQuaternion(new Q());
      const toLocal = parent.clone().invert();
      const fingerAxis = middle.clone().normalize();
      const aim = new Q().setFromUnitVectors(fingerAxis, fingers.clone().applyQuaternion(toLocal).normalize());
      if (index && pinky) {
        // Palm normal from the model's own knuckles (it differs between the two hands).
        const normal = new V().crossVectors(fingerAxis, index.sub(pinky).normalize()).normalize();
        if (mirror) normal.negate();
        const dir = fingers.clone().applyQuaternion(toLocal).normalize();
        const flat = (v: Vector3) => v.clone().addScaledVector(dir, -v.dot(dir)).normalize();
        const now = flat(normal.clone().applyQuaternion(aim));
        const want = flat(palm.clone().applyQuaternion(toLocal));
        if (now.lengthSq() > 0.5 && want.lengthSq() > 0.5) {
          const angle = Math.atan2(new V().crossVectors(now, want).dot(dir), now.dot(want));
          aim.premultiply(new Q().setFromAxisAngle(dir, angle));
        }
      }
      pose[`${handName}.quaternion`] = { x: aim.x, y: aim.y, z: aim.z, w: aim.w };
    }
    for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
      curl.forEach((x, joint) => {
        pose[`${side}Hand${finger}${joint + 1}.rotation`] = { x, y: 0, z: 0 };
      });
    }
    return pose;
  }
}

type GesturePose = Record<string, { x: number; y: number; z: number; w?: number }>;
