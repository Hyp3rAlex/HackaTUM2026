import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { TurnRecord } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { type LoadedCase, parseCase } from './caseRepository';
import type { ComposeRequest, ReplyPhraser } from './llm';
import { PatientSession } from './session';
import { containsTerm } from './text';

/** Elena Ruiz: the case adapted from PriMock57 day4_consultation06. */
const casePath = fileURLToPath(new URL('../../../cases/headache-primock-06.json', import.meta.url));
const loaded: LoadedCase = parseCase(JSON.parse(readFileSync(casePath, 'utf8')));

let counter = 0;
const session = () => new PatientSession(loaded, 'elena', { sessionId: `h${counter++}`, audioAvailable: false });
function ask(s: PatientSession, text: string): TurnRecord {
  return s.submitTurn({ clientEventId: `h-${counter++}-xxxxxxxx`, text, input: 'typed', interruptedPatient: false, delivery: 'text' });
}

describe('headache case (PriMock57 day4_consultation06)', () => {
  it('is listed for students and credits its source', () => {
    expect(loaded.data.listed).toBe(true);
    expect(loaded.data.clinical.attribution).toMatch(/PriMock57.*CC BY 4\.0/);
  });

  it('traces every fact to the source, or marks it as authored', () => {
    for (const fact of loaded.data.clinical.facts) {
      if (fact.source.system === 'primock57') expect(fact.source.reference).toMatch(/^PriMock57 day4_consultation06: /);
      else expect(fact.source.reference).toMatch(/not in the PriMock57 source/);
    }
  });

  it('answers the core history in her own words', () => {
    const s = session();
    expect(ask(s, 'How can I help you today?').disclosure.communicatedFactIds).toEqual(['pc_headache']);
    expect(ask(s, 'How bad is the pain, out of ten?').patient.text).toMatch(/kidney stone/);
    expect(ask(s, 'Have you taken anything for it?').disclosure.communicatedFactIds).toEqual(['tx_paracetamol']);
    expect(ask(s, 'Any weakness in your arms or legs?').patient.segments[0]?.kind).toBe('negative');
  });

  it('hedges on what the source never asked, instead of inventing a "no"', () => {
    const s = session();
    for (const question of ['Do you have a fever?', 'Any neck stiffness?', 'Have you noticed a rash?']) {
      const turn = ask(s, question);
      expect(turn.disclosure.communicatedFactIds).toEqual([]);
      expect(turn.patient.text).toMatch(/haven't|don't know/);
    }
  });

  it('keeps her fear of a tumour or stroke until she trusts the student', () => {
    const blunt = session();
    const early = ask(blunt, 'What are you most worried it might be?');
    expect(early.disclosure.communicatedFactIds).not.toContain('ice_fear');
    for (const term of ['tumour', 'stroke', 'hypochondriac']) expect(containsTerm(early.patient.text, term)).toBe(false);

    const kind = session();
    ask(kind, "Hello, I'm Sam, one of the medical students. Thank you for calling.");
    ask(kind, "I'm sorry you're going through this, that sounds really frightening.");
    ask(kind, 'How can I help you today?');
    ask(kind, 'I can understand why you are worried. Take your time.');
    expect(ask(kind, 'What are you most worried it might be?').disclosure.communicatedFactIds).toContain('ice_fear');
  });

  it('answers the video-call opener instead of hedging', () => {
    expect(ask(session(), 'Hello, can you hear me okay?').patient.text).toMatch(/hear you/);
  });
});

describe('composed replies (live mode, fake model)', () => {
  const request = (text: string) => ({ clientEventId: `c-${counter++}-xxxxxxxx`, text, input: 'typed' as const, interruptedPatient: false, delivery: 'text' as const });
  const composer = (reply: string, seen: ComposeRequest[] = []): ReplyPhraser => ({
    phrase: async () => [],
    compose: async (r) => {
      seen.push(r);
      return reply;
    },
  });

  it('replaces the planned segments with one reply that still records the fact', async () => {
    const s = session();
    const turn = await s.submitTurnAsync(request('When did it start?'), { phraser: composer('Um, this morning. About four hours ago, it just came on suddenly.') });
    expect(turn.patient.source).toBe('llm');
    expect(turn.patient.segments).toHaveLength(1);
    expect(turn.patient.segments[0]?.factIds).toEqual(['pc_onset']);
  });

  it('answers an off-script question from the backstory without inventing medicine', async () => {
    const s = session();
    const seen: ComposeRequest[] = [];
    const turn = await s.submitTurnAsync(request('What were you doing at the time?'), { phraser: composer("I was just at home. I'd got up, I was fine, and then it came.", seen) });
    expect(turn.patient.source).toBe('llm');
    expect(turn.disclosure.communicatedFactIds).toEqual([]);
    expect(seen[0]?.backstory.some((line) => line.includes('Tomás'))).toBe(true);
    expect(seen[0]?.profile).toMatch(/worry a lot/);
  });

  it('rejects a reply that volunteers a fact the student has not asked for', async () => {
    const s = session();
    const turn = await s.submitTurnAsync(request('When did it start?'), { phraser: composer('This morning, about four hours ago. And I vomited twice.') });
    expect(turn.patient.source).not.toBe('llm');
    expect(turn.validation.flags.join(' ')).toMatch(/composed:llm_rejected:leak:assoc_nausea/);
    expect(turn.disclosure.communicatedFactIds).not.toContain('assoc_nausea');
  });

  it('rejects invented numbers and never shows the model a locked fear', async () => {
    const s = session();
    const seen: ComposeRequest[] = [];
    const turn = await s.submitTurnAsync(request('What are you worried it is?'), { phraser: composer('I had this for two weeks, to be honest.', seen) });
    expect(turn.validation.flags.join(' ')).toMatch(/unauthorized_number/);
    expect(JSON.stringify(seen)).not.toMatch(/tumour|stroke/i);
  });
});

