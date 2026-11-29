import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SubmitTurnRequest, TurnRecord } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { layFor, parseCase } from './caseRepository';
import { PatientSession } from './session';
import { containsTerm } from './text';
import { numbersIn } from './validator';

/** Lucia Ferri "the rambler": a third person with the same medical history, between the minimizer and Daniela. */
const read = (name: string) => parseCase(JSON.parse(readFileSync(fileURLToPath(new URL(`../../../cases/${name}`, import.meta.url)), 'utf8')));
const elena = read('headache-primock-06.json');
const daniela = read('headache-primock-06b-daniela.json');
const lucia = read('headache-primock-06c-lucia.json');
const RAMBLER = 'rambler';
const persona = lucia.personaById.get(RAMBLER)!;

let n = 0;
const open = (loaded: typeof elena, id: string) => new PatientSession(loaded, id, { sessionId: `l${n++}` });
const ask = (s: PatientSession, text: string, extra: Partial<SubmitTurnRequest> = {}): TurnRecord =>
  s.submitTurn({ clientEventId: `lucia-${n++}-xxxxx`, text, input: 'typed', interruptedPatient: false, delivery: 'text', ...extra });
const state = (s: PatientSession) => s.toInstructorView().emotion.state;

describe('Lucia: same medical history', () => {
  it('has the same clinical content and disclosure conditions as Elena', () => {
    expect(lucia.data.clinical.facts).toEqual(elena.data.clinical.facts);
    expect(lucia.data.clinical.instructorOnly.expectedDiagnosis).toBe(elena.data.clinical.instructorOnly.expectedDiagnosis);
    expect(lucia.data.clinical.patient).toMatchObject({ age: elena.data.clinical.patient.age, sex: elena.data.clinical.patient.sex });
    const shape = (loaded: typeof elena) =>
      loaded.data.interview.rules.map(({ factId, topics, mode, minTrust, leakTerms, onlyWhenAsked }) => ({ factId, topics, mode, minTrust, leakTerms, onlyWhenAsked }));
    expect(shape(lucia)).toEqual(shape(elena));
    expect(lucia.data.interview.topics).toEqual(elena.data.interview.topics);
    expect(lucia.data.interview.forbiddenTerms).toEqual(elena.data.interview.forbiddenTerms);
  });

  it('says nothing that belongs to Elena or Daniela, and has her own voice', () => {
    const said = JSON.stringify([persona, lucia.data.interview.biography, lucia.data.interview.rules.map(({ lay, repeat, vague, deflection }) => ({ lay, repeat, vague, deflection }))]);
    for (const word of ['Elena', 'Ruiz', 'Tomás', 'marketing', 'Spanish', 'hypochondriac', 'Daniela', 'Weber', 'fintech', 'Hamburg', 'challenger']) expect(containsTerm(said, word), word).toBe(false);
    for (const other of [...elena.data.interview.personas, ...daniela.data.interview.personas]) {
      expect(persona.voice.local).not.toBe(other.voice.local);
      expect(persona.voice.realtime).not.toBe(other.voice.realtime);
    }
  });

  it('answers in her own words with the same numbers and recognisable key words', () => {
    for (const rule of lucia.data.interview.rules) {
      const theirs = elena.ruleByFactId.get(rule.factId)!;
      const allowed = new Set([layFor(theirs.lay, 'elena'), layFor(theirs.repeat, 'elena')].flatMap((text) => numbersIn(text ?? '')));
      for (const kind of ['lay', 'repeat'] as const) {
        const text = layFor(rule[kind], RAMBLER) ?? '';
        expect(text, `${rule.factId} ${kind}`).not.toBe('');
        expect(text, `${rule.factId} ${kind}`).not.toBe(layFor(theirs[kind], 'elena'));
        for (const number of numbersIn(text)) expect(allowed.has(number), `${rule.factId} ${kind}: "${number}"`).toBe(true);
      }
      if (rule.leakTerms.length > 0) expect(rule.leakTerms.some((term) => containsTerm(layFor(rule.lay, RAMBLER) ?? '', term)), rule.factId).toBe(true);
    }
  });

  it('gives no medical fact away in tangents, asides or small talk', () => {
    const terms = lucia.data.interview.rules.flatMap((rule) => rule.leakTerms);
    const lines = [
      persona.openingLine,
      ...persona.asides.flatMap((aside) => aside.lines),
      ...persona.styleExamples,
      ...lucia.data.interview.biography.map((item) => layFor(item.lay, RAMBLER) ?? ''),
      ...lucia.data.interview.rules.flatMap((rule) => [layFor(rule.vague, RAMBLER) ?? '', layFor(rule.deflection, RAMBLER) ?? '']),
    ];
    for (const line of lines) {
      for (const term of terms) expect(containsTerm(line, term), `"${term}" in "${line}"`).toBe(false);
      expect(numbersIn(line).filter((number) => number !== 'one'), line).toEqual([]);
    }
  });
});

describe('Lucia: the rambler', () => {
  it('starts friendly but nervous, not guarded', () => {
    expect(open(lucia, RAMBLER).toInstructorView().emotion.label).toBe('worried');
  });

  it('has plenty to ramble about, and no written line is longer than the engine allows', () => {
    const stories = lucia.data.interview.biography.filter((item) => item.id.startsWith('bio_story_'));
    expect(stories.length).toBeGreaterThanOrEqual(12);
    const lines = [...lucia.data.interview.biography.map((item) => layFor(item.lay, RAMBLER)), ...lucia.data.interview.rules.flatMap((rule) => [rule.lay, rule.vague].map((lay) => layFor(lay, RAMBLER)))];
    for (const line of lines) expect((line ?? '').split(/\s+/).length, line).toBeLessThanOrEqual(60);
  });

  it('drifts off first, and answers when the student steers back', () => {
    const s = open(lucia, RAMBLER);
    const first = ask(s, 'What brings you in today?');
    expect(first.patient.segments[0]?.kind).toBe('vague');
    expect(first.disclosure.communicatedFactIds).toEqual([]);
    expect(ask(s, 'I see. Can you tell me a bit more about that?').disclosure.communicatedFactIds).toContain('pc_headache');
  });

  it('never drifts on safety-relevant questions, even when brushed off', () => {
    // Live, a model turned a tangent on paracetamol into "I haven't tried anything": no tangents on history.
    const tangents = lucia.data.interview.rules.filter((rule) => rule.vague).map((rule) => rule.factId);
    expect(tangents).toEqual(['pc_headache', 'ice_idea', 'ice_expect']);
    const s = open(lucia, RAMBLER);
    ask(s, "It's only a headache. Stop wasting my time.");
    for (const [question, id] of [['Any problems with your vision?', 'assoc_vision'], ['Have you been sick?', 'assoc_nausea'], ['When did it start?', 'pc_onset'], ['Have you taken anything for it?', 'tx_paracetamol'], ['Any weakness or numbness anywhere?', 'neg_neuro']] as const) {
      expect(ask(s, question).disclosure.communicatedFactIds, question).toContain(id);
    }
  });

  const LISTENS = [
    "Hello, I'm Sam, one of the medical students. What brought you here today?",
    'Can you tell me more about when this started?',
    'So, to sum up, it started this morning, suddenly, on the left side. Is that right?',
    'Have you noticed anything with your vision?',
    'That sounds really hard. Have you been sick at all?',
    'How bad is it out of ten?',
    'So far: a sudden headache this morning, blurred vision and you were sick twice. Did I get that right?',
    'I can imagine that is frightening. Have you taken anything for it?',
    'Does anything run in the family?',
    'Let me summarise: it started suddenly, on the left, with zigzag lines. Is there anything I missed?',
  ];
  const KIND = [
    "Hello, I'm Sam, one of the medical students. What brought you here today?",
    'Can you tell me more about when this started?',
    'That sounds really difficult. I understand why you might be concerned.',
    'Thank you for telling me. Take your time. Have you noticed anything with your vision?',
    'I can imagine that is frightening. Have you been sick at all?',
    'How bad is it out of ten?',
    "I'm sorry you're going through this. Have you taken anything for it?",
    'Does anything run in the family?',
  ];
  const CHECKLIST = ['What is the problem?', 'When did it start?', 'Where does it hurt?', 'How bad is it out of ten?', 'Any problems with your vision?', 'Have you been sick?', 'Have you taken anything for it?', 'Any weakness anywhere?'];
  /** Turn (1-based) after which she would share her fear if asked; Infinity if never. */
  const unlocksAt = (loaded: typeof elena, id: string, script: readonly string[]) => {
    const s = open(loaded, id);
    const index = script.findIndex((line) => ask(s, line).emotion.after.trust >= 0.6);
    return index < 0 ? Infinity : index + 1;
  };

  it('is about as hard to win over as the minimizer, and harder than the worrier', () => {
    for (const script of [LISTENS, KIND]) {
      const turn = unlocksAt(lucia, RAMBLER, script);
      expect(turn).toBeGreaterThan(unlocksAt(elena, 'elena', script));
      expect(Math.abs(turn - unlocksAt(elena, 'minimizer', script))).toBeLessThanOrEqual(1);
    }
    expect(unlocksAt(lucia, RAMBLER, CHECKLIST)).toBe(Infinity);
  });

  it('tells her fear to a student who has earned it and asks', () => {
    const s = open(lucia, RAMBLER);
    expect(ask(s, 'What worries you most about it?').disclosure.communicatedFactIds).not.toContain('ice_fear');
    const kind = open(lucia, RAMBLER);
    for (const line of LISTENS) ask(kind, line);
    expect(ask(kind, 'What worries you most about it?').disclosure.communicatedFactIds).toContain('ice_fear');
  });

  it('a dismissive student never hears it, and nothing locked leaks', () => {
    const s = open(lucia, RAMBLER);
    for (const line of ['What is the problem?', 'When did it start? Be quick.', "It's only a headache. Stop wasting my time.", 'What are you worried about, then?', 'What do you want from me today?']) {
      const turn = ask(s, line);
      expect(turn.disclosure.communicatedFactIds).not.toContain('ice_fear');
      for (const term of ['tumour', 'stroke']) expect(containsTerm(turn.patient.text, term)).toBe(false);
      expect(turn.validation.flags).toEqual([]);
    }
    expect(state(s).trust).toBeLessThan(persona.start.trust);
  });

  it('being cut off hurts her more than it hurts the worrier', () => {
    const drop = (loaded: typeof elena, id: string) => {
      const s = open(loaded, id);
      const before = state(s).trust;
      ask(s, 'Any weakness?', { interruptedPatient: true });
      return before - state(s).trust;
    };
    expect(drop(lucia, RAMBLER)).toBeGreaterThan(drop(elena, 'elena'));
  });
});
