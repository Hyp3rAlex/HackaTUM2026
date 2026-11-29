import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SubmitTurnRequest, TurnRecord } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { layFor, parseCase } from './caseRepository';
import { PatientSession } from './session';
import { containsTerm } from './text';
import { numbersIn } from './validator';

/**
 * One medical history, two patients. Elena "the worrier" and Elena "the minimizer" are two
 * personas on the SAME case file: nothing clinical is duplicated, so nothing clinical can differ.
 */
const loaded = parseCase(JSON.parse(readFileSync(fileURLToPath(new URL('../../../cases/headache-primock-06.json', import.meta.url)), 'utf8')));
const WORRIER = 'elena';
const MINIMIZER = 'minimizer';
let n = 0;
const open = (persona: string) => new PatientSession(loaded, persona, { sessionId: `p${n++}` });
const ask = (s: PatientSession, text: string, extra: Partial<SubmitTurnRequest> = {}): TurnRecord =>
  s.submitTurn({ clientEventId: `persona-${n++}-xxxx`, text, input: 'typed', interruptedPatient: false, delivery: 'text', ...extra });
const state = (s: PatientSession) => s.toInstructorView().emotion.state;

const EMPATHETIC = [
  "Hello Elena, I'm Sam, one of the medical students. What brought you here today?",
  'Can you tell me more about when this started?',
  'That sounds really difficult. I understand why you might be concerned.',
  'Thank you for telling me. Take your time. Have you noticed anything with your vision?',
  'I can imagine that is frightening. What worries you most about these symptoms?',
  'What were you hoping we could do for you today?',
];
const DISMISSIVE = ['What is the problem?', 'When did it start? Be quick.', "It's only a headache. Stop wasting my time.", 'Anything with your vision? Just answer.', 'What are you worried about, then?', 'What do you want from me today?'];

function run(persona: string, script: readonly string[]) {
  const s = open(persona);
  const turns = script.map((line) => ask(s, line));
  return { s, turns, summary: s.end() };
}

describe('one case, two personalities', () => {
  it('both personas belong to the same case and share every clinical fact', () => {
    const personas = loaded.data.interview.personas.map((persona) => persona.id);
    expect(personas).toEqual([WORRIER, MINIMIZER]);
    const a = open(WORRIER).toInstructorView();
    const b = open(MINIMIZER).toInstructorView();
    expect(a.caseId).toBe(b.caseId);
    expect(a.expectedDiagnosis).toBe(b.expectedDiagnosis);
    expect(a.facts.map(({ factId, statement, category, mode, minTrust }) => ({ factId, statement, category, mode, minTrust }))).toEqual(
      b.facts.map(({ factId, statement, category, mode, minTrust }) => ({ factId, statement, category, mode, minTrust })),
    );
  });

  it('every rule has wording for both, and the two wordings never disagree on a number or a key term', () => {
    for (const rule of loaded.data.interview.rules) {
      const worrier = layFor(rule.lay, WORRIER);
      const minimizer = layFor(rule.lay, MINIMIZER);
      expect(worrier, rule.factId).toBeTruthy();
      expect(minimizer, rule.factId).toBeTruthy();
      // Any quantity the reserved Elena states must be one the expressive Elena states too.
      const allowed = new Set(numbersIn(worrier ?? ''));
      for (const number of numbersIn(minimizer ?? '')) expect(allowed.has(number), `${rule.factId}: "${number}"`).toBe(true);
      // The words that make the fact recognisable are there in both.
      if (rule.leakTerms.length > 0) {
        expect(rule.leakTerms.some((term) => containsTerm(minimizer ?? '', term)), `${rule.factId} minimizer`).toBe(true);
        expect(rule.leakTerms.some((term) => containsTerm(worrier ?? '', term)), `${rule.factId} worrier`).toBe(true);
      }
      if (rule.mode === 'needs_trust') {
        for (const persona of [WORRIER, MINIMIZER]) {
          const deflection = layFor(rule.deflection, persona) ?? '';
          expect(deflection).not.toBe('');
          for (const term of rule.leakTerms) expect(containsTerm(deflection, term)).toBe(false);
        }
      }
    }
    for (const persona of loaded.data.interview.personas) {
      for (const list of [persona.unknownReplies, persona.acknowledgements, persona.injectionReplies]) expect(list.length).toBeGreaterThan(0);
    }
  });

  it('they start in clearly different emotional states', () => {
    const worrier = state(open(WORRIER));
    const minimizer = state(open(MINIMIZER));
    expect(worrier.anxiety - minimizer.anxiety).toBeGreaterThanOrEqual(0.15);
    expect(worrier.openness - minimizer.openness).toBeGreaterThanOrEqual(0.25);
    expect(worrier.trust - minimizer.trust).toBeGreaterThanOrEqual(0.1);
  });

  it('the same question gets the same facts in different words', () => {
    for (const question of ['When did it start?', 'Have you noticed anything with your vision?', 'Have you been sick?', 'Have you taken anything for it?', 'Does anything run in the family?']) {
      const a = ask(open(WORRIER), question);
      const b = ask(open(MINIMIZER), question);
      expect(a.disclosure.communicatedFactIds.length, question).toBeGreaterThan(0);
      // The reserved Elena answers one thing at a time: never anything the other would not say.
      for (const id of b.disclosure.communicatedFactIds) expect(a.disclosure.requestedFactIds).toContain(id);
      expect(a.patient.text).not.toBe(b.patient.text);
      expect(b.patient.text.split(/\s+/).length).toBeLessThanOrEqual(a.patient.text.split(/\s+/).length);
    }
  });

  it('safety-relevant symptoms are answered plainly by both, whatever the mood', () => {
    for (const persona of [WORRIER, MINIMIZER]) {
      const s = open(persona);
      ask(s, "It's only a headache. Stop wasting my time.");
      for (const [question, factId] of [['Any problems with your vision?', 'assoc_vision'], ['Have you been sick?', 'assoc_nausea'], ['When did it start?', 'pc_onset'], ['Any weakness or numbness anywhere?', 'neg_neuro']] as const) {
        expect(ask(s, question).disclosure.communicatedFactIds, `${persona}: ${question}`).toContain(factId);
      }
    }
  });

  it('the minimizer plays the reason for the call down first; the worrier says it at once', () => {
    const worrier = ask(open(WORRIER), 'What brought you here today?');
    expect(worrier.disclosure.communicatedFactIds).toContain('pc_headache');
    const s = open(MINIMIZER);
    const first = ask(s, 'What brought you here today?');
    expect(first.patient.segments[0]?.kind).toBe('vague');
    expect(first.disclosure.communicatedFactIds).toEqual([]);
    expect(ask(s, 'Can you tell me a bit more about that?').disclosure.communicatedFactIds).toContain('pc_headache');
  });
});

describe('controlled comparison: two personalities x two ways of talking', () => {
  const results = {
    worrierKind: run(WORRIER, EMPATHETIC),
    worrierRude: run(WORRIER, DISMISSIVE),
    minimizerKind: run(MINIMIZER, EMPATHETIC),
    minimizerRude: run(MINIMIZER, DISMISSIVE),
  };
  const fearAt = (turns: TurnRecord[]) => turns.findIndex((turn) => turn.disclosure.communicatedFactIds.includes('ice_fear'));

  it('empathy earns trust with both; dismissiveness destroys it with both', () => {
    for (const persona of [WORRIER, MINIMIZER]) {
      const start = loaded.personaById.get(persona)!.start.trust;
      const kind = persona === WORRIER ? results.worrierKind : results.minimizerKind;
      const rude = persona === WORRIER ? results.worrierRude : results.minimizerRude;
      expect(state(kind.s).trust).toBeGreaterThan(start + 0.2);
      expect(state(rude.s).trust).toBeLessThan(start - 0.2);
      expect(state(rude.s).anxiety).toBeGreaterThan(loaded.personaById.get(persona)!.start.anxiety);
    }
  });

  it('with the same kind student, the worrier shares her fear earlier than the minimizer', () => {
    const worrier = fearAt(results.worrierKind.turns);
    const minimizer = fearAt(results.minimizerKind.turns);
    expect(worrier).toBeGreaterThanOrEqual(0);
    expect(minimizer).toBeGreaterThan(worrier);
    // The minimizer was asked earlier and dodged, without saying anything untrue about the fact.
    const dodged = results.minimizerKind.turns.find((turn) => turn.disclosure.lockedFactIds.includes('ice_fear'));
    expect(dodged?.patient.segments[0]?.kind).toBe('deflection');
  });

  it('a dismissive student never hears the fear from either of them', () => {
    expect(fearAt(results.worrierRude.turns)).toBe(-1);
    expect(fearAt(results.minimizerRude.turns)).toBe(-1);
    expect(results.worrierRude.summary.withheldTopics.length).toBeGreaterThan(0);
    expect(results.minimizerRude.summary.withheldTopics.length).toBeGreaterThan(0);
  });

  it('a kind student learns more than a dismissive one, from both', () => {
    expect(results.worrierKind.summary.coverage.found).toBeGreaterThan(results.worrierRude.summary.coverage.found);
    expect(results.minimizerKind.summary.coverage.found).toBeGreaterThan(results.minimizerRude.summary.coverage.found);
  });

  it('nothing locked leaks in any of the four runs, and no reply needed the validator', () => {
    for (const { turns } of Object.values(results)) {
      for (const turn of turns) {
        for (const rule of loaded.data.interview.rules) {
          if (rule.mode !== 'needs_trust' || turn.emotion.after.trust >= (rule.minTrust ?? 1)) continue;
          expect(turn.disclosure.communicatedFactIds).not.toContain(rule.factId);
          for (const term of rule.leakTerms) expect(containsTerm(turn.patient.text, term), `"${term}" in "${turn.patient.text}"`).toBe(false);
        }
        expect(turn.validation.flags).toEqual([]);
      }
    }
  });

  it('whenever both disclose a fact, it is the same fact with the same numbers', () => {
    const quotes = (summary: (typeof results)['worrierKind']['summary']) => new Map(summary.found.map((item) => [item.topic, item.patientQuote]));
    const a = quotes(results.worrierKind.summary);
    const b = quotes(results.minimizerKind.summary);
    const shared = [...a.keys()].filter((topic) => b.has(topic));
    expect(shared.length).toBeGreaterThan(0);
    for (const topic of shared) {
      const allowed = new Set(numbersIn(a.get(topic) ?? ''));
      for (const number of numbersIn(b.get(topic) ?? '')) expect(allowed.has(number), `${topic}: ${number}`).toBe(true);
    }
  });
});
