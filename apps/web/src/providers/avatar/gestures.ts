/**
 * Body gestures that TalkingHead does not ship with, as bone rotations (Euler XYZ, radians) in the
 * TalkingHead gesture-template format. They only use the standard TalkingHead/Mixamo bone names.
 *
 * hand_temple: the patient's left hand rests on her left temple (a headache sign). The arm angles were
 * found by a small search in the browser on Elena's rig: middle fingertip on the temple (error
 * ~1 cm), palm facing the head, wrist below and outside, elbow out to the side.
 * TalkingHead does not animate the shoulder bones, so the search kept them at their rest rotation.
 */
export type BodyGesture = "hand_temple";

type Rotation = { x: number; y: number; z: number };
export type GestureTemplate = Record<string, Rotation>;

const r = (x: number, y: number, z: number): Rotation => ({ x, y, z });

const HAND_TEMPLE: GestureTemplate = {
  "LeftArm.rotation": r(1.297, 0.131, 1.437),
  "LeftForeArm.rotation": r(-0.95, -0.541, 2.015),
  "LeftHand.rotation": r(-0.934, -1.122, -0.853),
  // Relaxed hand: fingers gently and evenly curled, more towards the pinky.
  "LeftHandThumb1.rotation": r(0.5, -0.2, 0.5),
  "LeftHandThumb2.rotation": r(-0.05, 0, -0.15),
  "LeftHandThumb3.rotation": r(0, 0, 0),
  "LeftHandIndex1.rotation": r(0.15, 0, 0),
  "LeftHandIndex2.rotation": r(0.2, 0, 0),
  "LeftHandIndex3.rotation": r(0.1, 0, 0),
  "LeftHandMiddle1.rotation": r(0.2, 0, 0),
  "LeftHandMiddle2.rotation": r(0.25, 0, 0),
  "LeftHandMiddle3.rotation": r(0.1, 0, 0),
  "LeftHandRing1.rotation": r(0.3, 0, 0),
  "LeftHandRing2.rotation": r(0.3, 0, 0),
  "LeftHandRing3.rotation": r(0.15, 0, 0),
  "LeftHandPinky1.rotation": r(0.4, 0, 0),
  "LeftHandPinky2.rotation": r(0.35, 0, 0),
  "LeftHandPinky3.rotation": r(0.15, 0, 0),
};

export const BODY_GESTURES: Readonly<
  Record<
    BodyGesture,
    { template: GestureTemplate; seconds: number; transitionMs: number }
  >
> = {
  hand_temple: { template: HAND_TEMPLE, seconds: 4, transitionMs: 800 },
};

/** Adds the custom gestures to a TalkingHead instance's templates (under their own names). */
export function registerGestures(
  templates: Record<string, GestureTemplate>,
): void {
  for (const [name, gesture] of Object.entries(BODY_GESTURES))
    templates[name] = gesture.template;
}
