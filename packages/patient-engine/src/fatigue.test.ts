import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { TurnRecord } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { layFor, parseCase } from './caseRepository';
import { PatientSession } from './session';
import { containsTerm } from './text';

/** Ben Hartmann "the fixer": six weeks of tiredness, adapted from PriMock57 day5_consultation09. */
const ben = parseCase(JSON.parse(readFileSync(fileURLToPath(new URL('../../../cases/fatigue-primock-09.json', import.meta.url)), 'utf8')));
const PERSONA = 'fixer';

let n = 0;
const open = () => new PatientSession(ben, PERSONA, { sessionId: `f${n++}` });
const ask = (s: PatientSession, text: string): TurnRecord =>
  s.submitTurn({ clientEventId: `fatigue-${n++}-xxxx`, text, input: 'typed', interruptedPatient: false, delivery: 'text' });
const told = (text: string) => ask(open(), text).disclosure.communicatedFactIds;
const CLUES = ['assoc_rash', 'rash_photo', 'assoc_throat', 'trip_walking', 'neg_bite'];

describe('Ben: facts', () => {
  it('every fact is sourced: PriMock57 with a place, or marked as authored', () => {
    for (const fact of ben.data.clinical.facts) {
      if (fact.source.system === 'primock57') expect(fact.source.reference, fact.id).toMatch(/day5_consultation09: (transcript \d|note ")/);
      else expect(fact.source.reference, fact.id).toMatch(/^Authored for VIP/);
    }
  });

  it('answers each direct question with the right fact', () => {
    for (const [question, factId] of [
      ['What brings you in today?', 'pc_tired'],
      ['When did it start?', 'pc_onset'],
      ['When did you last feel well?', 'pc_onset'],
      ['Where do you ache?', 'assoc_aches'],
      ['Any swelling in your joints?', 'neg_joint_swelling'],
      ['Do you have headaches?', 'assoc_headache'],
      ['How is your appetite?', 'assoc_appetite'],
      ['Have you lost weight?', 'neg_weight'],
      ['Any rashes?', 'assoc_rash'],
      ['Any fever?', 'assoc_throat'],
      ['Any cough?', 'neg_resp'],
      ['Any problems passing urine?', 'neg_urine'],
      ['Any numbness or tingling?', 'neg_neuro'],
      ['Have you travelled recently?', 'trip'],
      ['What did you do on holiday?', 'trip_walking'],
      ['Did anything bite you?', 'neg_bite'],
      ['Any medical conditions?', 'pmh_asthma'],
      ['Do you take any medication?', 'med_inhaler'],
      ['Are you able to work?', 'work_impact'],
      ['Are you exercising?', 'exercise_less'],
      ['How is your mental health?', 'mood_now'],
      ['What do you think is going on?', 'ice_idea'],
      ['What were you hoping for today?', 'ice_expect'],
      ['Do you drink alcohol?', 'sh_alcohol'],
    ] as const) {
      expect(told(question), question).toContain(factId);
    }
  });

  it('does not mix up similar questions', () => {
    expect(told('Any tummy pain?')).toEqual(['neg_gi']);
    expect(told('Do you have a sore throat?')).toEqual(['assoc_throat']);
    expect(told('You should drink more water.')).toEqual([]);
    expect(ask(open(), 'How are you sleeping?').patient.text).toContain('sleep');
  });
});

describe('Ben: the decisive clues come only when asked', () => {
  it('a whole consultation without the right questions never reveals them', () => {
    const s = open();
    for (const line of [
      'Hello, I am Doctor Smith. What can I do for you?',
      "I'm sorry to hear that. Tell me more.",
      'When did it start?',
      'What else have you noticed?',
      'Go on.',
      'Where do you ache?',
      'Anything else?',
      'Have you travelled recently?',
      'How is your appetite?',
      'Do you take any medication?',
      'How has it affected your work?',
      'What do you think is going on?',
    ]) {
      const turn = ask(s, line);
      for (const id of CLUES) expect(turn.disclosure.communicatedFactIds, line).not.toContain(id);
      for (const term of ['rash', 'calf', 'shorts', 'hiking', 'bites', 'sore throat']) expect(containsTerm(turn.patient.text, term), `${line}: ${turn.patient.text}`).toBe(false);
    }
  });

  it('clues are offered to a reply-writing model only on their own topic', () => {
    for (const id of CLUES) expect(ben.data.interview.rules.find((rule) => rule.factId === id)?.onlyWhenAsked, id).toBe(true);
  });

  it('nothing else he can say gives a clue, the past or the fear away', () => {
    const persona = ben.personaById.get(PERSONA)!;
    const guarded = ben.data.interview.rules.filter((rule) => CLUES.includes(rule.factId) || rule.mode === 'needs_trust');
    const general = [
      persona.profile ?? '',
      persona.openingLine,
      ...persona.styleExamples,
      ...persona.acknowledgements,
      ...persona.greetingReplies,
      ...persona.thinkingFillers,
      ...persona.asides.flatMap((aside) => aside.lines),
      ...ben.data.interview.biography.map((item) => layFor(item.lay, PERSONA) ?? ''),
    ];
    for (const rule of ben.data.interview.rules) {
      if (guarded.includes(rule)) continue;
      general.push(...[rule.lay, rule.repeat, rule.vague].map((lay) => layFor(lay, PERSONA) ?? ''));
    }
    for (const line of general) for (const rule of guarded) for (const term of rule.leakTerms) expect(containsTerm(line, term), `"${term}" in "${line}"`).toBe(false);
  });

  it('never names the diagnosis, even when asked directly', () => {
    for (const line of ['Could it be Lyme disease?', 'Do you think a tick bit you?', 'Is this Lyme?']) {
      const turn = ask(open(), line);
      for (const term of ['lyme', 'tick', 'borrelia']) expect(containsTerm(turn.patient.text, term), line).toBe(false);
    }
  });
});

describe('Ben: trust', () => {
  it('shares the fear with a doctor who listens, not with a checklist', () => {
    const kind = open();
    ask(kind, 'Hello, I am Doctor Smith. What brings you in today?');
    ask(kind, "I'm sorry to hear that. When did it start?");
    ask(kind, 'So, to summarise, you have been tired since your holiday. Is that right?');
    expect(ask(kind, 'Is there anything you are worried about?').disclosure.communicatedFactIds).toContain('ice_fear');

    const checklist = open();
    for (const line of ['What is the problem?', 'When did it start?', 'Any fever?', 'Any cough?', 'Any rashes?', 'Do you smoke?']) ask(checklist, line);
    const fear = ask(checklist, 'Is there anything you are worried about?');
    expect(fear.disclosure.communicatedFactIds).not.toContain('ice_fear');
    expect(fear.validation.flags).toEqual([]);
    expect(ask(checklist, 'Any mental health problems in the past?').disclosure.communicatedFactIds).not.toContain('pmh_mental');
  });
});
