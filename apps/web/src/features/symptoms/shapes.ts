/**
 * Geometry of the atlas diagrams. Original drawing, generated in code: a smooth silhouette built
 * from control points, and one polygon set per region that is clipped to that silhouette.
 *
 * Side convention (the only place it is decided): shapes are authored for the VIEWER'S LEFT half
 * and mirrored. In the anterior view the viewer's left is the patient's RIGHT; in the posterior
 * view the viewer's left is the patient's LEFT.
 *
 * Educational diagram, not a validated anatomical atlas.
 */
import type { AnatomicalRegionId, Side } from './regions';

export type DiagramView = 'anterior' | 'posterior';
export type Point = readonly [number, number];
export type ClipName = 'body' | 'head' | 'neck';

export interface RegionShape {
  /** Unique within the atlas: `${diagram}:${view}:${regionId}`. */
  key: string;
  regionId: AnatomicalRegionId;
  view: DiagramView;
  /** Which silhouette clips the polygons. */
  clip: ClipName;
  polygons: readonly (readonly Point[])[];
  /** Draw the polygons as closed splines through their points (organic boundaries). */
  smooth?: boolean;
}

/** Which patient side is drawn on the viewer's left / right half of a view. */
export function sideOnViewerLeft(view: DiagramView): Side {
  return view === 'anterior' ? 'right' : 'left';
}

export function sideOnViewerRight(view: DiagramView): Side {
  return view === 'anterior' ? 'left' : 'right';
}

const round = (value: number): number => Math.round(value * 10) / 10;

// ---- smooth outlines --------------------------------------------------------------------------

interface OutlinePoint {
  x: number;
  y: number;
  /** A sharp corner (armpit, crotch): the curve does not round through it. */
  corner?: boolean;
}

const pt = (x: number, y: number, corner = false): OutlinePoint => (corner ? { x, y, corner } : { x, y });

/** Closed Catmull-Rom spline through the points, as cubic Béziers. */
function smoothClosedPath(points: readonly OutlinePoint[]): string {
  const count = points.length;
  const at = (index: number): OutlinePoint => points[((index % count) + count) % count] as OutlinePoint;
  const first = at(0);
  let d = `M${round(first.x)} ${round(first.y)}`;
  for (let i = 0; i < count; i += 1) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1x = p1.corner ? p1.x + (p2.x - p1.x) / 3 : p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.corner ? p1.y + (p2.y - p1.y) / 3 : p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.corner ? p2.x - (p2.x - p1.x) / 3 : p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.corner ? p2.y - (p2.y - p1.y) / 3 : p2.y - (p3.y - p1.y) / 6;
    d += `C${round(c1x)} ${round(c1y)} ${round(c2x)} ${round(c2y)} ${round(p2.x)} ${round(p2.y)}`;
  }
  return `${d}Z`;
}

/** A half outline running from the top centre to the bottom centre, completed by its mirror image. */
function symmetricOutline(half: readonly OutlinePoint[], centre: number): string {
  const mirrored = half
    .slice(1, -1)
    .reverse()
    .map((point) => ({ ...point, x: 2 * centre - point.x }));
  return smoothClosedPath([...half, ...mirrored]);
}

// ---- whole body -------------------------------------------------------------------------------

export const BODY_VIEWBOX = { x: 12, y: 2, width: 176, height: 448 } as const;
const BODY_CENTRE = 100;

const BODY_HALF: readonly OutlinePoint[] = [
  pt(100, 8), // crown
  pt(89, 10.5),
  pt(82, 20),
  pt(80, 33),
  pt(82, 46),
  pt(87, 56), // jaw
  pt(91, 62),
  pt(91, 70), // neck
  pt(88, 77),
  pt(76, 83), // trapezius
  pt(59.5, 86.5),
  pt(49, 94.5), // shoulder
  pt(45, 110),
  pt(44, 135),
  pt(41, 164), // elbow
  pt(36, 195),
  pt(30.5, 226), // wrist
  pt(26, 238),
  pt(20, 247), // thumb
  pt(19, 254),
  pt(24, 255),
  pt(25.5, 266),
  pt(27, 277),
  pt(32, 283), // finger tips
  pt(38, 278),
  pt(41, 262),
  pt(42.5, 244),
  pt(43.5, 230), // wrist, inner
  pt(49, 200),
  pt(55, 170),
  pt(59, 140),
  pt(63.5, 113, true), // armpit
  pt(66, 130),
  pt(69, 152),
  pt(71, 172), // waist
  pt(67.5, 195),
  pt(64, 216), // hip
  pt(62.5, 245),
  pt(64, 280),
  pt(68.5, 310), // knee
  pt(68, 326),
  pt(65.5, 350), // calf
  pt(69, 384),
  pt(75, 410), // ankle
  pt(73.5, 422),
  pt(67, 434),
  pt(68.5, 441.5),
  pt(79, 443.5), // toes
  pt(88.5, 439),
  pt(90.5, 425),
  pt(89, 409),
  pt(92.5, 380),
  pt(93.5, 350),
  pt(91.5, 326),
  pt(92.5, 308),
  pt(96.5, 275),
  pt(98.5, 248),
  pt(100, 238, true), // crotch
];

export const BODY_OUTLINE = symmetricOutline(BODY_HALF, BODY_CENTRE);

type SidePolygons = Record<string, readonly Point[]>;

/** Limb regions on the viewer's left half; identical in both views. */
const BODY_LIMBS: SidePolygons = {
  shoulder: [[40, 70], [72, 70], [72, 104], [63.5, 113], [40, 113]],
  'upper-arm': [[30, 113], [63.5, 113], [59.5, 156], [30, 156]],
  elbow: [[26, 156], [59.5, 156], [57, 180], [26, 180]],
  forearm: [[18, 180], [57, 180], [50, 224], [18, 224]],
  wrist: [[14, 224], [50, 224], [49, 240], [14, 240]],
  hand: [[10, 240], [49, 240], [49, 263], [10, 263]],
  fingers: [[10, 263], [49, 263], [49, 292], [10, 292]],
  thigh: [[54, 247], [100, 247], [100, 302], [54, 302]],
  knee: [[54, 302], [100, 302], [100, 334], [54, 334]],
  'lower-leg': [[54, 334], [100, 334], [100, 402], [54, 402]],
  ankle: [[54, 402], [100, 402], [100, 419], [54, 419]],
  foot: [[54, 419], [100, 419], [100, 433], [54, 433]],
  toes: [[54, 433], [100, 433], [100, 452], [54, 452]],
};

const HIP_ANTERIOR: readonly Point[] = [[56, 207], [62, 207], [100, 231], [100, 247], [56, 247]];
const HIP_POSTERIOR: readonly Point[] = [[56, 200], [84, 200], [92, 236], [100, 241], [100, 247], [56, 247]];

const mirror = (polygon: readonly Point[], centre: number): Point[] => polygon.map(([x, y]) => [2 * centre - x, y] as const);

function shape(diagram: string, view: DiagramView, regionId: AnatomicalRegionId, clip: ClipName, polygons: readonly (readonly Point[])[]): RegionShape {
  return { key: `${diagram}:${view}:${regionId}`, regionId, view, clip, polygons };
}

/** One shape per side from a viewer's-left polygon. `id` receives the PATIENT'S side. */
function pair(diagram: string, view: DiagramView, clip: ClipName, centre: number, polygon: readonly Point[], id: (side: Side) => AnatomicalRegionId): RegionShape[] {
  return [
    shape(diagram, view, id(sideOnViewerLeft(view)), clip, [polygon]),
    shape(diagram, view, id(sideOnViewerRight(view)), clip, [mirror(polygon, centre)]),
  ];
}

/** Region shapes of the whole-body diagram, in reading order (head to toes). */
export function bodyShapes(view: DiagramView): RegionShape[] {
  const both = (polygon: readonly Point[], id: (side: Side) => AnatomicalRegionId) => pair('body', view, 'body', BODY_CENTRE, polygon, id);
  const mid = (regionId: AnatomicalRegionId, polygon: readonly Point[]) => shape('body', view, regionId, 'body', [polygon]);
  const limb = (part: string): readonly Point[] => BODY_LIMBS[part] as readonly Point[];

  const trunk: RegionShape[] =
    view === 'anterior'
      ? [
          mid('neck-anterior', [[88, 62], [112, 62], [112, 79], [88, 79]]),
          ...both(limb('shoulder'), (s) => `shoulder-${s}`),
          mid('thorax-sternal', [[91, 79], [109, 79], [109, 150], [91, 150]]),
          ...both([[72, 70], [88, 70], [88, 79], [91, 79], [91, 150], [77, 150], [77, 104], [72, 104]], (s) => `thorax-pectoral-${s}`),
          ...both([[63.5, 113], [72, 104], [77, 104], [77, 150], [60, 150]], (s) => `thorax-lateral-${s}`),
          ...both([[60, 150], [100, 150], [100, 190], [60, 190]], (s) => (s === 'right' ? 'abdomen-ruq' : 'abdomen-luq')),
          ...both([[60, 190], [100, 190], [100, 231], [62, 207]], (s) => (s === 'right' ? 'abdomen-rlq' : 'abdomen-llq')),
          ...both(HIP_ANTERIOR, (s) => `hip-${s}`),
        ]
      : [
          mid('neck-posterior', [[88, 62], [112, 62], [112, 74], [88, 74]]),
          mid('back-cervical', [[86, 74], [114, 74], [114, 96], [86, 96]]),
          ...both(limb('shoulder'), (s) => `shoulder-${s}`),
          ...both([[72, 70], [88, 70], [88, 74], [86, 74], [86, 96], [90, 96], [90, 150], [60, 150], [63.5, 113], [72, 104]], (s) => `back-scapular-${s}`),
          mid('back-thoracic', [[90, 96], [110, 96], [110, 150], [90, 150]]),
          mid('back-lumbar', [[60, 150], [140, 150], [140, 200], [60, 200]]),
          mid('back-sacral', [[84, 200], [116, 200], [108, 236], [100, 241], [92, 236]]),
          ...both(HIP_POSTERIOR, (s) => `hip-${s}`),
        ];

  return [
    mid('head', [[60, 0], [140, 0], [140, 62], [60, 62]]),
    ...trunk,
    ...(['upper-arm', 'elbow', 'forearm', 'wrist', 'hand', 'fingers'] as const).flatMap((part) => both(limb(part), (s) => `${part}-${s}`)),
    ...(['thigh', 'knee', 'lower-leg', 'ankle', 'foot', 'toes'] as const).flatMap((part) => both(limb(part), (s) => `${part}-${s}`)),
  ];
}

// ---- head and neck detail ---------------------------------------------------------------------

export const HEAD_VIEWBOX = { x: 0, y: 2, width: 160, height: 212 } as const;
const HEAD_CENTRE = 80;

const HEAD_HALF: readonly OutlinePoint[] = [
  pt(80, 8),
  pt(60, 11),
  pt(44, 23),
  pt(34, 44),
  pt(31, 68),
  pt(31.5, 92),
  pt(34.5, 114),
  pt(41, 134),
  pt(53, 150),
  pt(66, 159),
  pt(80, 162),
];

const NECK_HALF: readonly OutlinePoint[] = [
  pt(80, 124, true),
  pt(57, 124, true),
  pt(57, 166),
  pt(51, 183),
  pt(32, 193),
  pt(9, 200),
  pt(2, 206, true),
  pt(2, 216, true),
  pt(80, 216, true),
];

export const HEAD_OUTLINE = symmetricOutline(HEAD_HALF, HEAD_CENTRE);
export const NECK_OUTLINE = symmetricOutline(NECK_HALF, HEAD_CENTRE);

/**
 * Region shapes of the enlarged head and neck, front or back. Painted in order: broad base areas
 * first, then the smaller curved regions on top of them, so the boundaries follow the anatomy and
 * no gap can open between neighbours.
 */
export function headShapes(view: DiagramView): RegionShape[] {
  const both = (clip: ClipName, polygon: readonly Point[], id: (side: Side) => AnatomicalRegionId, smooth = false) =>
    pair('head', view, clip, HEAD_CENTRE, polygon, id).map((entry) => (smooth ? { ...entry, smooth } : entry));
  const mid = (regionId: AnatomicalRegionId, polygon: readonly Point[], clip: ClipName = 'head') => shape('head', view, regionId, clip, [polygon]);
  const curved = (regionId: AnatomicalRegionId, polygon: readonly Point[]): RegionShape => ({ ...mid(regionId, polygon), smooth: true });
  const neckCentre: readonly Point[] = [[63, 120], [97, 120], [95.5, 172], [103, 220], [57, 220], [64.5, 172]];
  const neckSide: readonly Point[] = [[0, 120], [63, 120], [64.5, 172], [57, 220], [0, 220]];

  if (view === 'anterior') {
    return [
      ...both('head', [[0, 0], [80, 0], [80, 80], [0, 80]], (s) => `head-parietal-${s}`),
      mid('head-facial', [[0, 80], [160, 80], [160, 140], [0, 140]]),
      ...both('head', [[10, 54], [34, 47], [48, 44], [57, 52], [56, 76], [52, 96], [40, 104], [10, 108]], (s) => `head-temporal-${s}`, true),
      curved('head-mandibular', [[14, 108], [40, 113], [50, 127], [63, 136], [80, 138], [97, 136], [110, 127], [120, 113], [146, 108], [150, 180], [10, 180]]),
      curved('head-frontal', [[46, 46], [60, 34], [80, 30], [100, 34], [114, 46], [117, 60], [114, 73], [98, 70], [80, 72], [62, 70], [46, 73], [43, 60]]),
      curved('head-orbital', [[43, 73], [60, 68.5], [80, 71.5], [100, 68.5], [117, 73], [120, 84], [114, 95], [99, 98.5], [87, 94], [80, 90], [73, 94], [61, 98.5], [46, 95], [40, 84]]),
      curved('head-nasal', [[80, 87], [86, 97], [91.5, 109], [88, 116.5], [80, 119], [72, 116.5], [68.5, 109], [74, 97]]),
      curved('head-oral', [[61.5, 130], [69, 123.500], [80, 122], [91, 123.500], [98.5, 130], [92, 138], [80, 141], [68, 138]]),
      mid('neck-anterior', neckCentre, 'neck'),
      ...both('neck', neckSide, (s) => `neck-lateral-${s}`),
    ];
  }
  return [
    ...both('head', [[0, 0], [80, 0], [80, 120], [0, 120]], (s) => `head-parietal-${s}`),
    curved('head-occipital', [[4, 104], [40, 97], [60, 89], [80, 86], [100, 89], [120, 97], [156, 104], [160, 185], [0, 185]]),
    ...both('head', [[8, 62], [34, 58], [46, 64], [50, 82], [47, 102], [38, 116], [8, 120]], (s) => `head-temporal-${s}`, true),
    mid('neck-posterior', neckCentre, 'neck'),
    ...both('neck', neckSide, (s) => `neck-lateral-${s}`),
  ];
}

// ---- helpers ----------------------------------------------------------------------------------

export function polygonsToPath(polygons: readonly (readonly Point[])[]): string {
  return polygons.map((polygon) => `M${polygon.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}Z`).join('');
}

/** The SVG path of a region, before clipping to its silhouette. */
export function shapePath(target: RegionShape): string {
  if (!target.smooth) return polygonsToPath(target.polygons);
  return target.polygons.map((polygon) => smoothClosedPath(polygon.map(([x, y]) => ({ x, y })))).join('');
}

/** Mean of the polygon vertices: enough to tell which half of the drawing a shape is on. */
export function shapeCentre(target: RegionShape): Point {
  let x = 0;
  let y = 0;
  let count = 0;
  for (const polygon of target.polygons) {
    for (const point of polygon) {
      x += point[0];
      y += point[1];
      count += 1;
    }
  }
  return [x / Math.max(1, count), y / Math.max(1, count)];
}
