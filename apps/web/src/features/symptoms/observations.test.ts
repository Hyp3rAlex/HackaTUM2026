import { describe, expect, it } from 'vitest';
import { createObservation, documentedSymptoms, loadObservations, observationsReducer, observationsToText, parseObservations, saveObservations, type SymptomObservation } from './observations';

const make = (id: string): SymptomObservation => createObservation(id, 'head-temporal-left', 'throbbing', 1000);

describe('createObservation', () => {
  it('is student-entered, unconfirmed, prefilled and has no severity', () => {
    const entry = make('a');
    expect(entry.source).toBe('student-entered');
    expect(entry.patientTold).toBe(false);
    expect(entry.details.site).toBe('Left temporal (temple)');
    expect(entry.details.character).toBe('Throbbing');
    expect(entry.details.uncertain).toBe(false);
    // "Not assessed" is not the same as "no pain".
    expect(entry.details.severity).toBeNull();
    expect(entry.details.severity).not.toBe(0);
  });
});

describe('observationsReducer', () => {
  it('adds, ignores duplicate ids, updates and removes without mutating', () => {
    const first = observationsReducer([], { type: 'add', observation: make('a') });
    const second = observationsReducer(first, { type: 'add', observation: make('b') });
    expect(second.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(observationsReducer(second, { type: 'add', observation: make('a') })).toBe(second);

    const updated = observationsReducer(second, { type: 'update', id: 'a', patch: { patientTold: true }, details: { onset: 'this morning', uncertain: true } });
    expect(updated[0]?.patientTold).toBe(true);
    expect(updated[0]?.source).toBe('student-entered');
    expect(updated[0]?.details.onset).toBe('this morning');
    expect(updated[0]?.details.uncertain).toBe(true);
    expect(updated[0]?.details.site).toBe('Left temporal (temple)');
    expect(updated[1]).toBe(second[1]);
    expect(second[0]?.details.onset).toBe('');

    expect(observationsReducer(updated, { type: 'remove', id: 'a' }).map((entry) => entry.id)).toEqual(['b']);
    expect(observationsReducer(updated, { type: 'clear' })).toEqual([]);
  });

  it('keeps severity within 0-10, and distinguishes 0 from not assessed', () => {
    const state = [make('a')];
    const severity = (value: number | null) => observationsReducer(state, { type: 'update', id: 'a', patch: {}, details: { severity: value } })[0]?.details.severity;
    expect(severity(0)).toBe(0);
    expect(severity(7)).toBe(7);
    expect(severity(14)).toBe(10);
    expect(severity(-3)).toBe(0);
    expect(severity(Number.NaN)).toBeNull();
    expect(severity(null)).toBeNull();
  });
});

describe('observationsToText', () => {
  it('is empty without observations', () => {
    expect(observationsToText([])).toBe('');
  });

  it('states the source and never presents an entry as confirmed', () => {
    const plain = observationsToText([make('a')]);
    expect(plain).toContain('documented by the student, not verified');
    expect(plain).toContain('- Left temporal (temple): throbbing pain (student-entered). Severity: not assessed.');

    const detailed = observationsReducer([make('a')], { type: 'update', id: 'a', patch: { patientTold: true }, details: { onset: 'Two days ago.', severity: 0, uncertain: true, note: 'worse with light' } });
    expect(observationsToText(detailed)).toContain('(student-entered, patient told me, uncertain). Onset: Two days ago. Severity: 0/10. Note: worse with light.');
  });
});

describe('persistence', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), data };
  };

  it('round-trips through storage, per key', () => {
    const store = memory();
    saveObservations('s1', [make('a')], store);
    expect(loadObservations('s1', store)).toEqual([make('a')]);
    expect(loadObservations('s2', store)).toEqual([]);
  });

  it('survives missing, broken or throwing storage', () => {
    expect(loadObservations('s1', null)).toEqual([]);
    const store = memory();
    store.data.set('sentia.symptoms.s1', '{not json');
    expect(loadObservations('s1', store)).toEqual([]);
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadObservations('s1', throwing)).toEqual([]);
    expect(() => saveObservations('s1', [make('a')], throwing)).not.toThrow();
  });

  it('drops malformed entries and repairs fields', () => {
    const parsed = parseObservations([
      { id: 'ok', regionId: 'knee-left', descriptorId: 'swelling', source: 'made-up', details: { severity: 'high', onset: 5 } },
      { id: 'bad-region', regionId: 'tail', descriptorId: 'swelling' },
      { id: 'bad-descriptor', regionId: 'knee-left', descriptorId: 'itchy' },
      null,
      'text',
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.source).toBe('student-entered');
    expect(parsed[0]?.details.severity).toBeNull();
    expect(parsed[0]?.details.onset).toBe('');
    expect(parsed[0]?.details.site).toBe('Left knee');
    expect(parseObservations('nope')).toEqual([]);
  });

  it('gives the entries that are handed in: what and where, plus only the details that were filled in', () => {
    const store = memory();
    const filled = observationsReducer([make('a'), make('b')], { type: 'update', id: 'a', patch: { patientTold: true }, details: { onset: 'this morning', severity: 7 } });
    saveObservations('s1', filled, store);
    expect(documentedSymptoms('s1', store)).toEqual([
      { id: 'a', label: 'Left temporal (temple): throbbing pain', detail: 'Patient told me · Severity: 7/10 · Onset: this morning' },
      { id: 'b', label: 'Left temporal (temple): throbbing pain', detail: '' },
    ]);
    expect(documentedSymptoms('other', store)).toEqual([]);
  });
});
