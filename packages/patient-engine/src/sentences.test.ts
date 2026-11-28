import { describe, expect, it } from 'vitest';
import { settledSentences, splitSentences } from './sentences';

describe('sentence splitting', () => {
  it('splits a reply into spoken sentences and glues tiny fragments to a neighbour', () => {
    expect(splitSentences('It started on Tuesday. It comes on the stairs.')).toEqual(['It started on Tuesday.', 'It comes on the stairs.']);
    expect(splitSentences('Well. It started on Tuesday.')).toEqual(['Well. It started on Tuesday.']);
    expect(splitSentences('It started on Tuesday. Honestly.')).toEqual(['It started on Tuesday. Honestly.']);
    expect(splitSentences('Mm.')).toEqual(['Mm.']);
    expect(splitSentences('')).toEqual([]);
  });

  it('reports a sentence as settled only when later text can no longer change it', () => {
    const full = 'Since Tuesday, I think. It comes on when I climb the stairs at the depot. Is that bad?';
    // Every prefix must only ever announce sentences that are in the final result, unchanged.
    const final = splitSentences(full);
    let announced = 0;
    for (let length = 1; length <= full.length; length += 1) {
      const settled = settledSentences(full.slice(0, length));
      expect(settled).toEqual(final.slice(0, settled.length));
      expect(settled.length).toBeGreaterThanOrEqual(announced);
      announced = settled.length;
    }
    expect(announced).toBeGreaterThanOrEqual(1);
  });

  it('holds a sentence back while a short fragment after it could still be attached', () => {
    expect(settledSentences('It started on Tuesday. Honestly')).toEqual([]);
    expect(settledSentences('It started on Tuesday. Honestly, it is')).toEqual(['It started on Tuesday.']);
    expect(settledSentences('It started on Tuesday.')).toEqual([]);
  });
});
