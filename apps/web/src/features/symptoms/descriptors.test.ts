import { describe, expect, it } from 'vitest';
import { DESCRIPTORS, OTHER_DESCRIPTORS, PAIN_DESCRIPTORS, buildQuestion, getDescriptor, hasClosedQuestion } from './descriptors';
import { REGIONS, getRegion } from './regions';

describe('descriptors', () => {
  it('has two groups of eight with unique ids', () => {
    expect(PAIN_DESCRIPTORS.map((entry) => entry.id)).toEqual(['sharp', 'aching', 'throbbing', 'burning', 'stabbing', 'pressure', 'cramping', 'shooting']);
    expect(OTHER_DESCRIPTORS.map((entry) => entry.id)).toEqual(['tingling', 'numbness', 'weakness', 'tremor', 'swelling', 'tenderness', 'other', 'unknown']);
    expect(new Set(DESCRIPTORS.map((entry) => entry.id)).size).toBe(16);
  });
});

describe('buildQuestion', () => {
  it('builds the closed question from region and descriptor', () => {
    expect(buildQuestion(getRegion('head-left'), getDescriptor('throbbing'), 'closed')).toBe('Would you describe the pain on the left side of your head as throbbing?');
    expect(buildQuestion(getRegion('thorax-sternal'), getDescriptor('pressure'), 'closed')).toBe('Would you describe the pain in the middle of your chest, behind the breastbone as a feeling of pressure or tightness?');
    expect(buildQuestion(getRegion('hand-right'), getDescriptor('tingling'), 'closed')).toBe('Do you have any tingling in your right hand?');
  });

  it('builds an open question that does not name the descriptor', () => {
    expect(buildQuestion(getRegion('head-left'), getDescriptor('throbbing'), 'open')).toBe('How would you describe the pain on the left side of your head?');
    expect(buildQuestion(getRegion('hand-right'), getDescriptor('numbness'), 'open')).toBe('Can you tell me what you have been noticing in your right hand?');
    for (const descriptor of DESCRIPTORS) {
      const question = buildQuestion(getRegion('abdomen-rlq'), descriptor, 'open').toLowerCase();
      if (descriptor.id !== 'other') expect(question).not.toContain(descriptor.label.split(' ')[0]?.toLowerCase() ?? '');
    }
  });

  it('falls back to the open form where a closed question makes no sense', () => {
    const unknown = getDescriptor('unknown');
    expect(hasClosedQuestion(unknown)).toBe(false);
    expect(buildQuestion(getRegion('knee-left'), unknown, 'closed')).toBe(buildQuestion(getRegion('knee-left'), unknown, 'open'));
  });

  it('gives a well-formed question for every region and descriptor', () => {
    for (const region of REGIONS) {
      for (const descriptor of DESCRIPTORS) {
        for (const kind of ['open', 'closed'] as const) {
          const question = buildQuestion(region, descriptor, kind);
          expect(question).toMatch(/^[A-Z].*\?$/);
          expect(question).toContain(region.patientPhrase);
          expect(question).not.toMatch(/undefined|\s{2}/);
        }
      }
    }
  });
});
