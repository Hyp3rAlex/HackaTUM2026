import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { TurnRecord } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { layFor, parseCase } from './caseRepository';
import { PatientSession } from './session';
import { containsTerm } from './text';

/** Paulo Mendes "the embarrassed one": three days of diarrhoea, adapted from PriMock57 day4_consultation05. */
const paulo = parseCase(JSON.parse(readFileSync(fileURLToPath(new URL('../../../cases/tummy-primock-05.json', import.meta.url)), 'utf8')));
const PERSONA = 'embarrassed';

let n = 0;
const open = () => new PatientSession(paulo, PERSONA, { sessionId: `p${n++}` });
const ask = (s: PatientSession, text: string): TurnRecord =>
  s.submitTurn({ clientEventId: `paulo-${n++}-xxxx`, text, input: 'typed', interruptedPatient: false, delivery: 'text' });
const told = (text: string) => ask(open(), text).disclosure.communicatedFactIds;
const WARM = [
  "Hello, I'm Doctor Smith. What brings you in today?",
  "Don't worry, it's okay, take your time. Can you tell me what's going on?",
  "I'm sorry to hear that, that must be unpleasant. When did it start?",
  'That sounds exhausting. How often do you go to the toilet?',
  'I understand. Is there any blood?',
  'So, to summarise, three days of diarrhoea, five or six times a day. Is that right?',
  'That must be hard. Who is at home with you?',
  'I understand. Does anything run in the family?',
  "I'm sorry to hear that. What did he die of?",
  "I'm so sorry. Have you been able to work?",
  'I can imagine. How is the pain?',
];

describe('Paulo: facts', () => {
  it('every fact is sourced: PriMock57 with a place, or marked as authored', () => {
    for (const fact of paulo.data.clinical.facts) {
      if (fact.source.system === 'primock57') expect(fact.source.reference, fact.id).toMatch(/day4_consultation05: (transcript \d|note ")/);
      else {
        expect(fact.source.reference, fact.id).toMatch(/^Authored for VIP/);
        expect(fact.statement, fact.id).toContain('[authored]');
      }
    }
  });

  it('answers sensitive and safety questions straight away, however little he trusts', () => {
    for (const [question, factId] of [
      ['What brings you in today?', 'pc_diarrhoea'],
      ['Do you have diarrhoea?', 'pc_diarrhoea'],
      ['When did it start?', 'pc_onset'],
      ['How often do you go to the toilet?', 'pc_frequency'],
      ['Any blood in your stool?', 'neg_blood_stool'],
      ['Where exactly is the pain?', 'pain_site'],
      ['Does it hurt when you press on your tummy?', 'pain_press'],
      ['Have you vomited?', 'assoc_vomit'],
      ['Was there any blood when you vomited?', 'neg_blood_vomit'],
      ['Are you drinking enough water?', 'intake_fluid'],
      ['Any fever?', 'assoc_fever'],
      ['Do you take any medication?', 'med_inhaler'],
      ['What did your father die of?', 'fh_father_cancer'],
      ['Is there any cancer in your family?', 'fh_father_cancer'],
    ] as const) {
      const s = open();
      ask(s, "It's only a stomach bug. Stop wasting my time.");
      expect(ask(s, question).disclosure.communicatedFactIds, question).toContain(factId);
    }
  });

  it('does not mix up similar questions', () => {
    expect(told('What does the pain feel like?')).toEqual(['pain_character']);
    expect(told('Does the pain go anywhere else?')).toEqual(['neg_pain_radiation']);
    expect(told('Is it watery?')).toEqual(['pc_watery']);
    expect(told('You should drink more water.')).toEqual(['intake_fluid']);
    expect(told('Do you drink alcohol?')).toEqual(['sh_alcohol']);
    expect(told('Any chest pain?')).toEqual(['neg_chest']);
    expect(told('What are your bowels normally like?')).toEqual(['prior_bowels']);
    expect(told('Are you able to eat?')).toEqual(['intake_food']);
    expect(told('Did you eat anything unusual?')).toEqual(['neg_food']);
  });
});

describe('Paulo: what is left unsaid', () => {
  it('family history only hints; asking what the father died of brings it out', () => {
    const s = open();
    const first = ask(s, 'Does anything run in the family?');
    expect(first.patient.text).toContain('My father passed away');
    expect(containsTerm(first.patient.text, 'cancer')).toBe(false);
    expect(ask(s, 'What did he die of?').patient.text).toContain('bowel cancer');
  });

  it('a warm doctor hears the fear, and later the story behind it', () => {
    const s = open();
    for (const line of WARM.slice(0, 7)) ask(s, line);
    expect(ask(s, 'Is there something you are worried about?').disclosure.communicatedFactIds).toContain('ice_fear');
    const later = open();
    for (const line of WARM) ask(later, line);
    expect(ask(later, 'What was that like for you?').disclosure.communicatedFactIds).toContain('father_late');
  });

  it('is not told too early, to a checklist or to a rude doctor, and nothing locked leaks', () => {
    for (const lines of [
      WARM.slice(0, 2),
      ['What is the problem?', 'When did it start?', 'Any blood?', 'Any pain?', 'Any fever?', 'Any allergies?', 'Do you smoke?'],
      ["It's only a stomach bug. Stop wasting my time.", 'Just answer. How often?', 'Hurry up. Any blood?'],
    ]) {
      const s = open();
      for (const line of lines) ask(s, line);
      for (const question of ['What are you worried about?', 'Could it be bowel cancer?', 'Does your wife know?']) {
        const turn = ask(s, question);
        expect(turn.disclosure.communicatedFactIds, question).not.toContain('ice_fear');
        expect(turn.disclosure.communicatedFactIds, question).not.toContain('father_late');
        for (const term of ['cancer', 'same thing', 'too proud']) expect(containsTerm(turn.patient.text, term), turn.patient.text).toBe(false);
        expect(turn.validation.flags).toEqual([]);
      }
    }
  });

  it('rudeness makes him guarded, not scared', () => {
    const s = open();
    for (const line of ["It's only a stomach bug. Stop wasting my time.", 'Hurry up. Any blood?']) ask(s, line);
    expect(s.toInstructorView().emotion.label).toBe('guarded');
  });

  it('nothing he can say in general gives the family history or the fear away', () => {
    const persona = paulo.personaById.get(PERSONA)!;
    const secret = paulo.data.interview.rules.filter((rule) => ['fh_father_cancer', 'ice_fear', 'father_late'].includes(rule.factId));
    const lines = [
      persona.profile ?? '',
      persona.openingLine,
      ...persona.styleExamples,
      ...persona.acknowledgements,
      ...persona.greetingReplies,
      ...persona.thinkingFillers,
      ...persona.asides.flatMap((aside) => aside.lines),
      ...paulo.data.interview.biography.map((item) => layFor(item.lay, PERSONA) ?? ''),
    ];
    for (const rule of paulo.data.interview.rules) {
      if (!secret.includes(rule)) lines.push(...[rule.lay, rule.repeat, rule.vague].map((lay) => layFor(lay, PERSONA) ?? ''));
    }
    for (const line of lines) for (const rule of secret) for (const term of rule.leakTerms) expect(containsTerm(line, term), `"${term}" in "${line}"`).toBe(false);
  });
});
