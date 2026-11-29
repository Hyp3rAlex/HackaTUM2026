import { describe, expect, it } from "vitest";
import {
  BODY_GESTURES,
  registerGestures,
  type GestureTemplate,
} from "./gestures";

describe("body gestures", () => {
  it("registers hand_temple without touching the built-in templates", () => {
    const templates: Record<string, GestureTemplate> = { shrug: {} };
    registerGestures(templates);
    expect(Object.keys(templates).sort()).toEqual(["hand_temple", "shrug"]);
    expect(templates.hand_temple).toBe(BODY_GESTURES.hand_temple.template);
  });

  it("moves the arm chain and only uses finite rotations", () => {
    const template = BODY_GESTURES.hand_temple.template;
    for (const bone of ["LeftArm", "LeftForeArm", "LeftHand"])
      expect(template[`${bone}.rotation`]).toBeDefined();
    for (const rotation of Object.values(template))
      for (const value of Object.values(rotation))
        expect(Number.isFinite(value)).toBe(true);
  });
});
