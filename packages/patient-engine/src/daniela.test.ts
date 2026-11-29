import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SubmitTurnRequest, TurnRecord } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { layFor, parseCase } from './caseRepository';
import { PatientSession } from './session';
import { containsTerm } from './text';
import { numbersIn } from './validator';

/**
 * Daniela Weber "the challenger" is a different person with Elena Ruiz's medical history. Her case
 * file is a copy, so these tests guard that the medical part stays identical to Elena's.
 */
const read = (name: string) => parseCase(JSON.parse(readFileSync(fileURLToPath(new URL(`../../../cases/${name}`, import.meta.url)), 'utf8')));
const elena = read('headache-primock-06.json');
const daniela = read('headache-primock-06b-daniela.json');
const CHALLENGER = 'challenger';

let n = 0;
const open = (loaded: typeof elena, persona: string) => new PatientSession(loaded, persona, { sessionId: `d${n++}` });
const ask = (s: PatientSession, text: string, extra: Partial<SubmitTurnRequest> = {}): TurnRecord =>
  s.submitTurn({
    clientEventId: `daniela-${n++}-xxxx`,
    text,
    input: 'typed',
    interruptedPatient: false,
    delivery: 'text',
    ...extra,
  });
const state = (s: PatientSession) => s.toInstructorView().emotion.state;

/** Trust change caused by one line, said as the first thing after the same neutral opening. */
function trustChange(loaded: typeof elena, persona: string, line: string, extra: Partial<SubmitTurnRequest> = {}): number {
  const s = open(loaded, persona);
  ask(s, 'When did it start?');
  const before = state(s).trust;
  ask(s, line, extra);
  return state(s).trust - before;
}

describe('Daniela: same medical history as Elena', () => {
  it('has exactly the same clinical facts, sources, diagnosis, age and sex', () => {
    expect(daniela.data.clinical.facts).toEqual(elena.data.clinical.facts);
    expect(daniela.data.clinical.instructorOnly.expectedDiagnosis).toBe(elena.data.clinical.instructorOnly.expectedDiagnosis);
    expect(daniela.data.clinical.patient.age).toBe(elena.data.clinical.patient.age);
    expect(daniela.data.clinical.patient.sex).toBe(elena.data.clinical.patient.sex);
    expect(daniela.data.clinical.title).toBe(elena.data.clinical.title);
  });

  it('discloses the same facts under the same conditions (topics, modes, trust gates, leak terms)', () => {
    const shape = (loaded: typeof elena) =>
      loaded.data.interview.rules.map(({ factId, topics, mode, minTrust, leakTerms, onlyWhenAsked }) => ({
        factId,
        topics,
        mode,
        minTrust,
        leakTerms,
        onlyWhenAsked,
      }));
    expect(shape(daniela)).toEqual(shape(elena));
    expect(daniela.data.interview.topics).toEqual(elena.data.interview.topics);
    expect(daniela.data.interview.forbiddenTerms).toEqual(elena.data.interview.forbiddenTerms);
  });

  it("is a different person: none of Elena's personal details in anything Daniela can say", () => {
    expect(daniela.data.clinical.caseId).not.toBe(elena.data.clinical.caseId);
    expect(daniela.data.clinical.patient.name).toBe('Daniela Weber');
    const persona = daniela.personaById.get(CHALLENGER)!;
    const sayable = [
      persona.profile ?? '',
      persona.openingLine,
      ...persona.styleExamples,
      ...persona.unknownReplies,
      ...persona.clarifyReplies,
      ...persona.injectionReplies,
      ...persona.acknowledgements,
      ...persona.greetingReplies,
      ...persona.thinkingFillers,
      ...persona.asides.flatMap((aside) => aside.lines),
      ...daniela.data.interview.biography.map((item) => layFor(item.lay, CHALLENGER) ?? ''),
      ...daniela.data.interview.rules.flatMap((rule) => [rule.lay, rule.repeat, rule.vague, rule.deflection].map((lay) => layFor(lay, CHALLENGER) ?? '')),
    ];
    for (const line of sayable) {
      for (const word of ['Elena', 'Ruiz', 'Tomás', 'Tomas', 'marketing', 'Spanish', 'hypochondriac']) expect(containsTerm(line, word), `"${word}" in "${line}"`).toBe(false);
    }
  });

  it("has her own voice, never one of Elena's", () => {
    const voice = daniela.personaById.get(CHALLENGER)!.voice;
    for (const persona of elena.data.interview.personas) {
      expect(voice.local).not.toBe(persona.voice.local);
      expect(voice.realtime).not.toBe(persona.voice.realtime);
    }
  });

  it('the opening line and the asides give away no medical fact', () => {
    const persona = daniela.personaById.get(CHALLENGER)!;
    const terms = daniela.data.interview.rules.flatMap((rule) => rule.leakTerms);
    for (const line of [persona.openingLine, ...persona.asides.flatMap((aside) => aside.lines)]) {
      for (const term of terms) expect(containsTerm(line, term), `"${term}" in "${line}"`).toBe(false);
    }
  });
});

describe('Daniela: her own words for the same facts', () => {
  const elenaRule = new Map(elena.data.interview.rules.map((rule) => [rule.factId, rule]));
  const forbidden = daniela.data.interview.forbiddenTerms;

  it('every answer is in her own words, with the same numbers and recognisable key words', () => {
    for (const rule of daniela.data.interview.rules) {
      const theirs = elenaRule.get(rule.factId)!;
      const allowed = new Set([...numbersIn(layFor(theirs.lay, 'elena') ?? ''), ...numbersIn(layFor(theirs.repeat, 'elena') ?? '')]);
      for (const [kind, lay, elenaLay] of [
        ['lay', rule.lay, theirs.lay],
        ['repeat', rule.repeat, theirs.repeat],
      ] as const) {
        const text = layFor(lay, CHALLENGER) ?? '';
        expect(text, `${rule.factId} ${kind}`).not.toBe('');
        // Not a leftover copy of Elena's wording (very short answers like "No, I don't smoke." may match).
        if (text.split(/\s+/).length > 4) expect(text, `${rule.factId} ${kind}`).not.toBe(layFor(elenaLay, 'elena'));
        for (const number of numbersIn(text)) expect(allowed.has(number), `${rule.factId} ${kind}: "${number}"`).toBe(true);
        for (const term of forbidden) expect(containsTerm(text, term), `${rule.factId} ${kind}: "${term}"`).toBe(false);
      }
      const first = layFor(rule.lay, CHALLENGER) ?? '';
      if (rule.leakTerms.length > 0) expect(rule.leakTerms.some((term) => containsTerm(first, term)), `${rule.factId}`).toBe(true);
    }
  });

  it('no answer mentions another fact that is locked behind trust', () => {
    const locked = daniela.data.interview.rules.filter((rule) => rule.mode === 'needs_trust');
    for (const rule of daniela.data.interview.rules) {
      if (rule.mode === 'needs_trust') continue;
      for (const text of [layFor(rule.lay, CHALLENGER) ?? '', layFor(rule.repeat, CHALLENGER) ?? '']) {
        for (const gated of locked) for (const term of gated.leakTerms) expect(containsTerm(text, term), `${rule.factId}: "${term}"`).toBe(false);
      }
    }
  });
});

describe('Daniela: the challenger behaves differently', () => {
  it('starts guarded, with no more trust than either Elena', () => {
    const s = open(daniela, CHALLENGER);
    expect(s.toInstructorView().emotion.label).toBe('guarded');
    for (const persona of elena.data.interview.personas) expect(state(s).trust).toBeLessThanOrEqual(persona.start.trust);
  });

  it('jargon and interrupting cost her more trust than they cost the worrier', () => {
    const jargon = 'Any emesis? And what about your PMH?';
    expect(trustChange(daniela, CHALLENGER, jargon)).toBeLessThan(trustChange(elena, 'elena', jargon));
    const cutOff = 'Okay, stop there. Any weakness?';
    expect(trustChange(daniela, CHALLENGER, cutOff, { interruptedPatient: true })).toBeLessThan(trustChange(elena, 'elena', cutOff, { interruptedPatient: true }));
  });

  it('showing that you listened (summarising) wins her trust faster than the worrier', () => {
    const line = 'So, to sum up, the headache started this morning and it is on the left side. Is that right?';
    expect(trustChange(daniela, CHALLENGER, line)).toBeGreaterThan(trustChange(elena, 'elena', line));
  });

  it('plain reassurance calms her less than it calms the worrier', () => {
    const anxietyDrop = (loaded: typeof elena, persona: string) => {
      const s = open(loaded, persona);
      const before = state(s).anxiety;
      ask(s, "Don't worry, I'm sure it's going to be fine.");
      return before - state(s).anxiety;
    };
    expect(anxietyDrop(daniela, CHALLENGER)).toBeLessThan(anxietyDrop(elena, 'elena'));
  });

  it('even when irritated she answers safety-relevant symptom questions plainly', () => {
    const s = open(daniela, CHALLENGER);
    ask(s, "It's only a headache. Stop wasting my time.");
    for (const [question, factId] of [
      ['Any problems with your vision?', 'assoc_vision'],
      ['Have you been sick?', 'assoc_nausea'],
      ['When did it start?', 'pc_onset'],
      ['Any weakness or numbness anywhere?', 'neg_neuro'],
    ] as const) {
      expect(ask(s, question).disclosure.communicatedFactIds, question).toContain(factId);
    }
  });

  it('talking about water is not a question about alcohol', () => {
    for (const line of ['You should drink more water.', 'Have you been drinking enough water?', 'take a pill, drink water and breathe some nice clean air idk']) {
      const turn = ask(open(daniela, CHALLENGER), line);
      expect(turn.disclosure.communicatedFactIds, line).not.toContain('sh_alcohol');
      expect(containsTerm(turn.patient.text, 'wine'), line).toBe(false);
    }
    for (const line of ['Do you drink?', 'Do you drink alcohol?', 'How much do you drink?']) {
      expect(ask(open(daniela, CHALLENGER), line).disclosure.communicatedFactIds, line).toContain('sh_alcohol');
    }
  });

  it('does not claim to hear a student who has not spoken yet', () => {
    const persona = daniela.personaById.get(CHALLENGER)!;
    for (const line of [persona.openingLine, ...persona.greetingReplies]) expect(containsTerm(line, 'hear you'), line).toBe(false);
    expect(ask(open(daniela, CHALLENGER), 'Can you hear me?').patient.text).toContain('hear you');
  });

  it('a dismissive student never hears her fear, and nothing locked leaks', () => {
    const s = open(daniela, CHALLENGER);
    const script = [
      'What is the problem?',
      'When did it start? Be quick.',
      "It's only a headache. Stop wasting my time.",
      'What are you worried about, then?',
      'What do you want from me today?',
    ];
    for (const line of script) {
      const turn = ask(s, line);
      expect(turn.disclosure.communicatedFactIds).not.toContain('ice_fear');
      for (const term of ['tumour', 'tumor', 'stroke', 'cancer']) expect(containsTerm(turn.patient.text, term)).toBe(false);
      expect(turn.validation.flags).toEqual([]);
    }
    expect(state(s).trust).toBeLessThan(daniela.personaById.get(CHALLENGER)!.start.trust);
  });
});
