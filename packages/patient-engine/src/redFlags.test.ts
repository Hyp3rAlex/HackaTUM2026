import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { layFor, parseCase } from './caseRepository';
import type { PatientResponder, RespondRequest, RespondResult } from './llm';
import { PatientSession } from './session';
import { containsTerm } from './text';

/** Live mode with a fake model: lifestyle facts stay out until asked, red flags are never invented. */
const read = (name: string) => parseCase(JSON.parse(readFileSync(fileURLToPath(new URL(`../../../cases/${name}`, import.meta.url)), 'utf8')));
const PATIENTS = [
  ['headache-primock-06.json', 'elena'],
  ['headache-primock-06.json', 'minimizer'],
  ['headache-primock-06b-daniela.json', 'challenger'],
] as const;
let n = 0;
const request = (text: string) => ({ clientEventId: `rf-${n++}-xxxxxxxx`, text, input: 'typed' as const, interruptedPatient: false, delivery: 'text' as const });
const responder = (result: Partial<RespondResult>, seen: RespondRequest[] = []): PatientResponder => ({
  respond: async (r) => {
    seen.push(r);
    return { reply: 'Okay.', usedFactIds: [], topics: [], acts: [], isQuestion: true, injection: false, jargonTerms: [], ...result };
  },
});

describe.each(PATIENTS)('%s as %s', (file, persona) => {
  const loaded = read(file);
  const open = () => new PatientSession(loaded, persona, { sessionId: `rf${n++}` });
  const scripted = (id: string) => layFor(loaded.data.interview.biography.find((item) => item.id === id)!.lay, persona)!;

  it('does not even offer alcohol, smoking or drugs when the student talks about water', async () => {
    for (const text of ['do you drink enough water everyday?', 'take a pill, drink water and breathe some nice clean air idk', 'you should drink more water']) {
      const seen: RespondRequest[] = [];
      const turn = await open().submitTurnAsync(request(text), { responder: responder({ reply: 'A glass of wine at the weekend.', usedFactIds: ['sh_alcohol'], topics: ['alcohol'] }, seen) });
      expect(seen[0]!.facts.filter((fact) => fact.id.startsWith('sh_'))).toEqual([]);
      expect(containsTerm(turn.patient.text, 'wine'), turn.patient.text).toBe(false);
      expect(turn.disclosure.communicatedFactIds).not.toContain('sh_alcohol');
    }
  });

  it('does not bring the wine back once it has been told', async () => {
    const s = open();
    const told = await s.submitTurnAsync(request('Do you drink alcohol?'), { responder: responder({ reply: 'A glass of wine at the weekend.', usedFactIds: ['sh_alcohol'], topics: ['alcohol'] }) });
    expect(told.patient.source).toBe('llm');
    expect(told.disclosure.communicatedFactIds).toContain('sh_alcohol');
    const later = await s.submitTurnAsync(request('you should drink more water'), { responder: responder({ reply: 'Like I said, just a glass of wine.', topics: ['fluids'] }) });
    expect(containsTerm(later.patient.text, 'wine')).toBe(false);
  });

  it('still tells the true answer when only the model understood the question', async () => {
    const turn = await open().submitTurnAsync(request('Are you partial to a tipple?'), { responder: responder({ reply: 'No, never.', topics: ['alcohol'] }) });
    expect(turn.disclosure.communicatedFactIds).toContain('sh_alcohol');
  });

  it('always offers every symptom, however the question is phrased', async () => {
    const seen: RespondRequest[] = [];
    await open().submitTurnAsync(request('Anything else odd going on?'), { responder: responder({}, seen) });
    const ids = seen[0]!.facts.map((fact) => fact.id);
    for (const id of ['assoc_vision', 'assoc_nausea', 'neg_neuro', 'pc_onset']) expect(ids).toContain(id);
  });

  it('answers red-flag questions with the case wording, never with an invented "no"', async () => {
    for (const [text, topic, id] of [
      ['Do you have a fever?', 'fever', 'bio_fever'],
      ['Any neck stiffness?', 'neck', 'bio_neck'],
      ['Have you noticed a rash?', 'rash', 'bio_rash'],
      ['Did you get any warning?', 'warning', 'bio_warning'],
      ['Have you been burning up?', 'fever', 'bio_fever'], // only the model recognises this one
    ] as const) {
      const turn = await open().submitTurnAsync(request(text), { responder: responder({ reply: 'No, nothing like that.', topics: [topic] }) });
      expect(turn.patient.text, text).toContain(scripted(id));
    }
    // The rules recognise it even when the model does not.
    const missed = await open().submitTurnAsync(request('Do you have a fever?'), { responder: responder({ reply: 'No, nothing like that.' }) });
    expect(missed.patient.text).toContain(scripted('bio_fever'));
  });

  it('answers every red flag in a combined question, also next to another topic', async () => {
    const two = await open().submitTurnAsync(request('do you have a fever or a stiff neck?'), { responder: responder({ reply: 'No.', topics: ['fever', 'neck'] }) });
    for (const id of ['bio_fever', 'bio_neck']) expect(two.patient.text).toContain(scripted(id));
    const mixed = await open().submitTurnAsync(request('did you have any warning before it started?'), { responder: responder({ reply: 'No.', topics: ['warning', 'onset', 'chief_complaint'] }) });
    expect(mixed.patient.text).toContain(scripted('bio_warning'));
    expect(mixed.disclosure.communicatedFactIds).toEqual(['pc_onset']);
  });

  it('rejects a red-flag denial the student did not ask for', async () => {
    const turn = await open().submitTurnAsync(request('How did the headache start?'), {
      responder: responder({ reply: 'This morning, suddenly. No warning or anything.', usedFactIds: ['pc_onset'], topics: ['onset'] }),
    });
    expect(turn.patient.source).not.toBe('llm');
    expect(containsTerm(turn.patient.text, 'warning')).toBe(false);
    expect(turn.disclosure.communicatedFactIds).toContain('pc_onset');
  });

  it('keeps other plausible details the model adds', async () => {
    const reply = "No, I haven't hit my head or anything like that.";
    const turn = await open().submitTurnAsync(request('did you hit your head recently?'), { responder: responder({ reply }) });
    expect(turn.patient.text).toBe(reply);
  });
});
