/**
 * Anatomical region registry for the Symptom Atlas. Pure data: no case knowledge, no I/O.
 *
 * Left and right are ALWAYS the patient's. How a side is drawn (viewer's left or right) is decided
 * in `shapes.ts` and nowhere else.
 */

export type Side = 'left' | 'right';
export type Laterality = Side | 'midline';
export type RegionView = 'anterior' | 'posterior' | 'both';

/** Hint for a 3D examination camera. The atlas only passes it on; it does not know the avatar. */
export type CameraTarget = 'face' | 'eyes' | 'mouth' | 'neck' | 'chest' | 'abdomen' | 'leftHand' | 'rightHand' | 'bothHands' | 'head';

type UpperLimbPart = 'shoulder' | 'upper-arm' | 'elbow' | 'forearm' | 'wrist' | 'hand' | 'fingers';
type LowerLimbPart = 'hip' | 'thigh' | 'knee' | 'lower-leg' | 'ankle' | 'foot' | 'toes';

export type AnatomicalRegionId =
  | 'head'
  | `head-${Side}`
  | 'head-frontal'
  | `head-temporal-${Side}`
  | `head-parietal-${Side}`
  | 'head-occipital'
  | 'head-orbital'
  | 'head-nasal'
  | 'head-facial'
  | 'head-oral'
  | 'head-mandibular'
  | 'neck'
  | 'neck-anterior'
  | 'neck-posterior'
  | `neck-lateral-${Side}`
  | 'thorax'
  | 'thorax-sternal'
  | `thorax-pectoral-${Side}`
  | `thorax-lateral-${Side}`
  | 'abdomen'
  | 'abdomen-ruq'
  | 'abdomen-luq'
  | 'abdomen-rlq'
  | 'abdomen-llq'
  | 'back'
  | 'back-cervical'
  | 'back-thoracic'
  | 'back-lumbar'
  | 'back-sacral'
  | `back-scapular-${Side}`
  | `upper-limb-${Side}`
  | `${UpperLimbPart}-${Side}`
  | `lower-limb-${Side}`
  | `${LowerLimbPart}-${Side}`;

export interface AnatomicalRegion {
  id: AnatomicalRegionId;
  /** Clinical label for documentation, e.g. "Left temporal (temple)". */
  label: string;
  laterality: Laterality;
  view: RegionView;
  parent: AnatomicalRegionId | null;
  cameraTarget?: CameraTarget;
  /** Plain-language location with its preposition, for questions: "on the left side of your head". */
  patientPhrase: string;
}

const SIDES: readonly Side[] = ['right', 'left'];
const cap = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function region(
  id: AnatomicalRegionId,
  label: string,
  laterality: Laterality,
  view: RegionView,
  parent: AnatomicalRegionId | null,
  patientPhrase: string,
  cameraTarget?: CameraTarget,
): AnatomicalRegion {
  return cameraTarget ? { id, label, laterality, view, parent, patientPhrase, cameraTarget } : { id, label, laterality, view, parent, patientPhrase };
}

/** One entry per side. `make` receives the patient's side. */
function bilateral(make: (side: Side) => AnatomicalRegion): AnatomicalRegion[] {
  return SIDES.map(make);
}

const UPPER_LIMB: readonly { part: UpperLimbPart; label: string; phrase: (side: Side) => string; hand?: boolean }[] = [
  { part: 'shoulder', label: 'shoulder', phrase: (s) => `in your ${s} shoulder` },
  { part: 'upper-arm', label: 'upper arm', phrase: (s) => `in your ${s} upper arm` },
  { part: 'elbow', label: 'elbow', phrase: (s) => `in your ${s} elbow` },
  { part: 'forearm', label: 'forearm', phrase: (s) => `in your ${s} forearm` },
  { part: 'wrist', label: 'wrist', phrase: (s) => `in your ${s} wrist`, hand: true },
  { part: 'hand', label: 'hand', phrase: (s) => `in your ${s} hand`, hand: true },
  { part: 'fingers', label: 'fingers', phrase: (s) => `in the fingers of your ${s} hand`, hand: true },
];

const LOWER_LIMB: readonly { part: LowerLimbPart; label: string; phrase: (side: Side) => string }[] = [
  { part: 'hip', label: 'hip', phrase: (s) => `in your ${s} hip` },
  { part: 'thigh', label: 'thigh', phrase: (s) => `in your ${s} thigh` },
  { part: 'knee', label: 'knee', phrase: (s) => `in your ${s} knee` },
  { part: 'lower-leg', label: 'lower leg', phrase: (s) => `in your ${s} lower leg` },
  { part: 'ankle', label: 'ankle', phrase: (s) => `in your ${s} ankle` },
  { part: 'foot', label: 'foot', phrase: (s) => `in your ${s} foot` },
  { part: 'toes', label: 'toes', phrase: (s) => `in the toes of your ${s} foot` },
];

export const REGIONS: readonly AnatomicalRegion[] = [
  // ---- head ----
  region('head', 'Head', 'midline', 'both', null, 'in your head', 'head'),
  ...bilateral((s) => region(`head-${s}`, `${cap(s)} side of head`, s, 'both', 'head', `on the ${s} side of your head`, 'head')),
  region('head-frontal', 'Frontal (forehead)', 'midline', 'anterior', 'head', 'in your forehead', 'face'),
  ...bilateral((s) => region(`head-temporal-${s}`, `${cap(s)} temporal (temple)`, s, 'both', 'head', `in your ${s} temple`, 'head')),
  ...bilateral((s) => region(`head-parietal-${s}`, `${cap(s)} parietal (top of head)`, s, 'both', 'head', `on the top ${s} of your head`, 'head')),
  region('head-occipital', 'Occipital (back of head)', 'midline', 'posterior', 'head', 'at the back of your head', 'head'),
  region('head-orbital', 'Orbital (around the eyes)', 'midline', 'anterior', 'head', 'around your eyes', 'eyes'),
  region('head-nasal', 'Nasal', 'midline', 'anterior', 'head', 'around your nose', 'face'),
  region('head-facial', 'Facial (cheeks)', 'midline', 'anterior', 'head', 'in your cheeks', 'face'),
  region('head-oral', 'Oral (mouth)', 'midline', 'anterior', 'head', 'in or around your mouth', 'mouth'),
  region('head-mandibular', 'Mandibular (jaw)', 'midline', 'anterior', 'head', 'in your jaw', 'mouth'),

  // ---- neck ----
  region('neck', 'Neck', 'midline', 'both', null, 'in your neck', 'neck'),
  region('neck-anterior', 'Anterior neck', 'midline', 'anterior', 'neck', 'at the front of your neck', 'neck'),
  region('neck-posterior', 'Posterior neck', 'midline', 'posterior', 'neck', 'at the back of your neck', 'neck'),
  ...bilateral((s) => region(`neck-lateral-${s}`, `${cap(s)} lateral cervical`, s, 'both', 'neck', `on the ${s} side of your neck`, 'neck')),

  // ---- thorax ----
  region('thorax', 'Thorax', 'midline', 'anterior', null, 'in your chest', 'chest'),
  region('thorax-sternal', 'Sternal', 'midline', 'anterior', 'thorax', 'in the middle of your chest, behind the breastbone', 'chest'),
  ...bilateral((s) => region(`thorax-pectoral-${s}`, `${cap(s)} pectoral`, s, 'anterior', 'thorax', `on the ${s} side of your chest`, 'chest')),
  ...bilateral((s) => region(`thorax-lateral-${s}`, `${cap(s)} lateral thoracic`, s, 'anterior', 'thorax', `along the ${s} side of your ribcage`, 'chest')),

  // ---- abdomen: the four-quadrant system ----
  region('abdomen', 'Abdomen', 'midline', 'anterior', null, 'in your belly', 'abdomen'),
  region('abdomen-ruq', 'Right upper quadrant (RUQ)', 'right', 'anterior', 'abdomen', 'in the upper right part of your belly', 'abdomen'),
  region('abdomen-luq', 'Left upper quadrant (LUQ)', 'left', 'anterior', 'abdomen', 'in the upper left part of your belly', 'abdomen'),
  region('abdomen-rlq', 'Right lower quadrant (RLQ)', 'right', 'anterior', 'abdomen', 'in the lower right part of your belly', 'abdomen'),
  region('abdomen-llq', 'Left lower quadrant (LLQ)', 'left', 'anterior', 'abdomen', 'in the lower left part of your belly', 'abdomen'),

  // ---- back ----
  region('back', 'Back', 'midline', 'posterior', null, 'in your back'),
  region('back-cervical', 'Cervical back (base of neck)', 'midline', 'posterior', 'back', 'at the base of your neck, between your shoulders'),
  region('back-thoracic', 'Thoracic back', 'midline', 'posterior', 'back', 'in the middle of your back, between the shoulder blades'),
  region('back-lumbar', 'Lumbar back', 'midline', 'posterior', 'back', 'in your lower back'),
  region('back-sacral', 'Sacral', 'midline', 'posterior', 'back', 'at the very bottom of your back, around the tailbone'),
  ...bilateral((s) => region(`back-scapular-${s}`, `${cap(s)} scapular`, s, 'posterior', 'back', `around your ${s} shoulder blade`)),

  // ---- upper limbs ----
  ...bilateral((s) => region(`upper-limb-${s}`, `${cap(s)} upper limb`, s, 'both', null, `in your ${s} arm`)),
  ...UPPER_LIMB.flatMap((entry) =>
    bilateral((s) =>
      region(`${entry.part}-${s}`, `${cap(s)} ${entry.label}`, s, 'both', `upper-limb-${s}`, entry.phrase(s), entry.hand ? (s === 'left' ? 'leftHand' : 'rightHand') : undefined),
    ),
  ),

  // ---- lower limbs ----
  ...bilateral((s) => region(`lower-limb-${s}`, `${cap(s)} lower limb`, s, 'both', null, `in your ${s} leg`)),
  ...LOWER_LIMB.flatMap((entry) => bilateral((s) => region(`${entry.part}-${s}`, `${cap(s)} ${entry.label}`, s, 'both', `lower-limb-${s}`, entry.phrase(s)))),
];

const BY_ID: ReadonlyMap<string, AnatomicalRegion> = new Map(REGIONS.map((entry) => [entry.id, entry]));

export function isRegionId(value: unknown): value is AnatomicalRegionId {
  return typeof value === 'string' && BY_ID.has(value);
}

export function getRegion(id: AnatomicalRegionId): AnatomicalRegion {
  const found = BY_ID.get(id);
  if (!found) throw new Error(`Unknown anatomical region: ${id}`);
  return found;
}

export function regionLabel(id: AnatomicalRegionId): string {
  return getRegion(id).label;
}

/** The region itself first, then its parents up to the root. */
export function regionAncestry(id: AnatomicalRegionId): AnatomicalRegion[] {
  const chain: AnatomicalRegion[] = [];
  let current: AnatomicalRegion | undefined = getRegion(id);
  while (current && chain.length < 8) {
    chain.push(current);
    current = current.parent ? BY_ID.get(current.parent) : undefined;
  }
  return chain;
}

export function childRegions(id: AnatomicalRegionId): AnatomicalRegion[] {
  return REGIONS.filter((entry) => entry.parent === id);
}

/** True for the head and everything under it (used to highlight the head on the body diagram). */
export function isWithin(id: AnatomicalRegionId, ancestor: AnatomicalRegionId): boolean {
  return regionAncestry(id).some((entry) => entry.id === ancestor);
}

/**
 * "Examine region" is offered when the region (or a parent) is listed as examinable, or when it
 * shares its camera target with a listed region: the same 3D view shows both.
 */
export function canExamine(id: AnatomicalRegionId, examinable: readonly AnatomicalRegionId[] | undefined): boolean {
  if (!examinable || examinable.length === 0) return false;
  const chain = regionAncestry(id);
  if (chain.some((entry) => examinable.includes(entry.id))) return true;
  const target = chain[0]?.cameraTarget;
  if (!target) return false;
  return examinable.some((other) => BY_ID.get(other)?.cameraTarget === target);
}
