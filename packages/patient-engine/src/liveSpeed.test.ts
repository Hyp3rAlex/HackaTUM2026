import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SubmitTurnRequest } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { parseCase } from './caseRepository';
import { RuleBasedInterpreter } from './interpreter';
import type { PatientResponder, RespondResult } from './llm';
import { PatientSession, isBackchannel } from './session';

const loaded = parseCase(JSON.parse(readFileSync(fileURLToPath(new URL('../../../cases/chest-pain-01.json', import.meta.url)), 'utf8')));
let n = 0;
const request = (text: string, extra: Partial<SubmitTurnRequest> = {}): SubmitTurnRequest => ({ clientEventId: `live-speed-${n++}-x`, text, input: 'typed', interruptedPatient: false, delivery: 'audio', ...extra });
const session = () => new PatientSession(loaded, 'anxious', { sessionId: `ls-${n++}`, mode: 'live', audioAvailable: true });

function responder(result: Partial<RespondResult>, script?: (stream: Parameters<PatientResponder['respond']>[1]) => void) {
  const calls: string[] = [];
  const impl: PatientResponder = {
    async respond(req, stream) {
      calls.push(req.studentText);
      script?.(stream);
      return { reply: 'Since Tuesday.', usedFactIds: ['pc_onset'], topics: ['onset'], acts: ['closed_question'], isQuestion: true, injection: false, jargonTerms: [], ...result };
    },
  };
  return { impl, calls };
}

describe('live mode: fewer model calls', () => {
  it('answers a bare acknowledgement without calling the model', async () => {
    const { impl, calls } = responder({});
    const s = session();
    const record = await s.submitTurnAsync(request('Okay, thanks.'), { responder: impl });
    expect(calls).toEqual([]);
    expect(record.patient.source).toBe('template');
    expect(record.validation.flags).toContain('fast_path:backchannel');
    expect(record.disclosure.communicatedFactIds).toEqual([]);
    // Anything with content still goes to the model.
    await s.submitTurnAsync(request('Okay. When did it start?'), { responder: impl });
    expect(calls).toEqual(['Okay. When did it start?']);
  });

  it('only treats contentless listening noises as acknowledgements', () => {
    const interpreter = new RuleBasedInterpreter();
    const check = (text: string) => isBackchannel(text, interpreter.interpret(text, loaded, { previousTopics: [], pendingTopics: [] }));
    for (const text of ['Okay.', 'I see', 'Thank you!', 'mhm', 'Got it.']) expect(check(text), text).toBe(true);
    for (const text of ['Okay, and the smoking?', 'Okay?', 'Right?', 'Yes', 'No', 'Why?', 'Tell me more', 'Thanks, do you smoke?', 'I see you are worried']) expect(check(text), text).toBe(false);
  });
});

describe('live mode: head start for the voice', () => {
  it('hands over the first sentence once, and only the first', async () => {
    const prepared: [string, string][] = [];
    const { impl } = responder({ reply: 'It started on Tuesday. Five days ago now.' }, (stream) => {
      stream?.onLabels?.({ topics: ['onset'], acts: ['closed_question'] });
      stream?.onSentence?.('It started on Tuesday.', 0);
      stream?.onSentence?.('Five days ago now.', 1);
    });
    const s = session();
    const moodBefore = s.toSessionView().emotion;
    const record = await s.submitTurnAsync(request('When did it start?'), { responder: impl, prepareSpeech: (text, mood) => prepared.push([text, mood]) });
    expect(prepared).toEqual([['It started on Tuesday.', moodBefore]]);
    // The prepared sentence is exactly the first spoken segment, so its audio is found by text.
    expect(record.patient.segments[0]?.text).toBe('It started on Tuesday.');
  });

  it('speaks a reply in the mood the patient was in when the student spoke', async () => {
    const prepared: [string, string][] = [];
    const { impl } = responder({ reply: 'I am trying my best here.', usedFactIds: [], topics: [], acts: ['dismissive'], isQuestion: false }, (stream) => {
      stream?.onSentence?.('I am trying my best here.', 0);
    });
    const s = session();
    let before = s.toSessionView().emotion;
    for (const text of ['Hurry up, I do not have time.', 'Just answer, stop wasting my time.']) {
      const record = await s.submitTurnAsync(request(text), { responder: impl, prepareSpeech: (sentence, mood) => prepared.push([sentence, mood]) });
      expect(prepared[prepared.length - 1]?.[1]).toBe(before);
      before = record.emotion.label;
    }
  });

  it('prepares nothing for text-only replies', async () => {
    const prepared: string[] = [];
    const { impl } = responder({}, (stream) => stream?.onSentence?.('Since Tuesday.', 0));
    const s = session();
    await s.submitTurnAsync(request('When did it start?', { delivery: 'text' }), { responder: impl, prepareSpeech: (text) => prepared.push(text) });
    expect(prepared).toEqual([]);
  });
});
