import { describe, expect, it } from 'vitest';
import { REGIONS, canExamine, getRegion, isRegionId, regionAncestry, type AnatomicalRegionId } from './regions';
import { bodyShapes, headShapes, shapeCentre, sideOnViewerLeft, sideOnViewerRight, type DiagramView, type RegionShape } from './shapes';

const VIEWS: readonly DiagramView[] = ['anterior', 'posterior'];
const allShapes = (): RegionShape[] => VIEWS.flatMap((view) => [...bodyShapes(view), ...headShapes(view)]);
const centreX = (shapes: readonly RegionShape[], id: AnatomicalRegionId): number => {
  const found = shapes.find((shape) => shape.regionId === id);
  if (!found) throw new Error(`no shape for ${id}`);
  return shapeCentre(found)[0];
};

describe('region registry', () => {
  it('has unique ids and valid parents', () => {
    const ids = REGIONS.map((region) => region.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const region of REGIONS) {
      if (region.parent !== null) expect(isRegionId(region.parent), `${region.id} -> ${region.parent}`).toBe(true);
      expect(regionAncestry(region.id).length).toBeLessThan(4);
      expect(region.label.length).toBeGreaterThan(0);
      expect(region.patientPhrase).toMatch(/^(in|on|at|around|along) /);
    }
  });

  it('contains the required hierarchy', () => {
    const children = (parent: AnatomicalRegionId) => REGIONS.filter((region) => region.parent === parent).map((region) => region.id);
    expect(children('head')).toEqual(expect.arrayContaining(['head-frontal', 'head-temporal-left', 'head-temporal-right', 'head-parietal-left', 'head-parietal-right', 'head-occipital', 'head-orbital', 'head-nasal', 'head-facial', 'head-oral', 'head-mandibular']));
    expect(children('neck').sort()).toEqual(['neck-anterior', 'neck-lateral-left', 'neck-lateral-right', 'neck-posterior']);
    expect(children('thorax').sort()).toEqual(['thorax-lateral-left', 'thorax-lateral-right', 'thorax-pectoral-left', 'thorax-pectoral-right', 'thorax-sternal']);
    expect(children('abdomen').sort()).toEqual(['abdomen-llq', 'abdomen-luq', 'abdomen-rlq', 'abdomen-ruq']);
    expect(children('back').sort()).toEqual(['back-cervical', 'back-lumbar', 'back-sacral', 'back-scapular-left', 'back-scapular-right', 'back-thoracic']);
    expect(children('upper-limb-left')).toEqual(['shoulder-left', 'upper-arm-left', 'elbow-left', 'forearm-left', 'wrist-left', 'hand-left', 'fingers-left']);
    expect(children('lower-limb-right')).toEqual(['hip-right', 'thigh-right', 'knee-right', 'lower-leg-right', 'ankle-right', 'foot-right', 'toes-right']);
  });

  it('keeps laterality consistent with ids, labels and parents', () => {
    for (const region of REGIONS) {
      if (region.id.endsWith('-left')) expect(region.laterality).toBe('left');
      if (region.id.endsWith('-right')) expect(region.laterality).toBe('right');
      if (region.laterality === 'left') expect(region.label).toMatch(/left/i);
      if (region.laterality === 'right') expect(region.label).toMatch(/right/i);
      if (region.laterality !== 'midline' && region.patientPhrase) expect(region.patientPhrase).toContain(region.laterality);
      const parent = region.parent ? getRegion(region.parent) : null;
      if (parent && parent.laterality !== 'midline') expect(region.laterality).toBe(parent.laterality);
    }
    expect(getRegion('abdomen-ruq').laterality).toBe('right');
    expect(getRegion('abdomen-llq').laterality).toBe('left');
  });

  it('pairs every left region with a right one', () => {
    for (const region of REGIONS.filter((entry) => entry.id.endsWith('-left'))) {
      const twin = region.id.replace(/-left$/, '-right');
      expect(isRegionId(twin), twin).toBe(true);
    }
  });

  it('offers examination only for listed regions, their children or a shared camera target', () => {
    expect(canExamine('head-temporal-left', ['head'])).toBe(true);
    expect(canExamine('fingers-left', ['hand-left'])).toBe(true);
    expect(canExamine('fingers-right', ['hand-left'])).toBe(false);
    expect(canExamine('knee-left', ['head', 'hand-left'])).toBe(false);
    expect(canExamine('head', undefined)).toBe(false);
    expect(canExamine('head', [])).toBe(false);
  });
});

describe('diagram shapes', () => {
  it('draws only known regions, with unique keys, in a view the registry allows', () => {
    const shapes = allShapes();
    expect(new Set(shapes.map((shape) => shape.key)).size).toBe(shapes.length);
    for (const shape of shapes) {
      expect(isRegionId(shape.regionId), shape.regionId).toBe(true);
      const allowed = getRegion(shape.regionId).view;
      expect(allowed === 'both' || allowed === shape.view, `${shape.regionId} in ${shape.view}`).toBe(true);
      for (const polygon of shape.polygons) expect(polygon.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('draws every specific region somewhere', () => {
    const drawn = new Set(allShapes().map((shape) => shape.regionId));
    const broad = new Set<AnatomicalRegionId>(['head-left', 'head-right', 'neck', 'thorax', 'abdomen', 'back', 'upper-limb-left', 'upper-limb-right', 'lower-limb-left', 'lower-limb-right']);
    for (const region of REGIONS) if (!broad.has(region.id)) expect(drawn.has(region.id), region.id).toBe(true);
  });

  it("puts the patient's left on the viewer's right in the anterior view, and the opposite from behind", () => {
    expect(sideOnViewerLeft('anterior')).toBe('right');
    expect(sideOnViewerRight('anterior')).toBe('left');
    expect(sideOnViewerLeft('posterior')).toBe('left');
    expect(sideOnViewerRight('posterior')).toBe('right');

    const front = bodyShapes('anterior');
    const back = bodyShapes('posterior');
    for (const part of ['hand', 'shoulder', 'knee', 'toes', 'hip'] as const) {
      expect(centreX(front, `${part}-left`)).toBeGreaterThan(centreX(front, `${part}-right`));
      expect(centreX(back, `${part}-left`)).toBeLessThan(centreX(back, `${part}-right`));
    }
    expect(centreX(front, 'abdomen-luq')).toBeGreaterThan(centreX(front, 'abdomen-ruq'));
    expect(centreX(front, 'thorax-pectoral-left')).toBeGreaterThan(centreX(front, 'thorax-pectoral-right'));
    expect(centreX(back, 'back-scapular-left')).toBeLessThan(centreX(back, 'back-scapular-right'));

    const face = headShapes('anterior');
    const nape = headShapes('posterior');
    expect(centreX(face, 'head-temporal-left')).toBeGreaterThan(centreX(face, 'head-temporal-right'));
    expect(centreX(nape, 'head-temporal-left')).toBeLessThan(centreX(nape, 'head-temporal-right'));
    expect(centreX(face, 'neck-lateral-left')).toBeGreaterThan(centreX(face, 'neck-lateral-right'));
  });

  it('mirrors paired shapes exactly about the midline', () => {
    const front = bodyShapes('anterior');
    expect(centreX(front, 'hand-left') + centreX(front, 'hand-right')).toBeCloseTo(200, 5);
    const face = headShapes('anterior');
    expect(centreX(face, 'head-parietal-left') + centreX(face, 'head-parietal-right')).toBeCloseTo(160, 5);
    expect(centreX(face, 'head-facial')).toBeCloseTo(80, 5);
  });
});
