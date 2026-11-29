import type { TranscriptLine } from '@vip/shared';
import type { FeedbackData } from './feedbackData';

/** A complete, synthetic consultation for the export tests. */
export function sampleFeedback(overrides: Partial<FeedbackData> = {}): FeedbackData {
  return {
    patientName: 'Elena Ruiz, 32',
    date: '2026-11-28',
    summary: {
      sessionId: 'session-1',
      caseTitle: 'Headache',
      persona: 'The downplayer',
      turns: 3,
      found: [
        { category: 'presenting_complaint', topic: 'Main symptom', patientQuote: 'A tight feeling, like a band.', viaTrust: false },
        { category: 'social_history', topic: 'Smoking', patientQuote: 'Ten a day, "more or less".', viaTrust: true },
      ],
      partiallyElicited: [{ topic: 'Duration', patientQuote: 'A while now.' }],
      missedTopics: [
        { category: 'medication', topic: 'Current medication' },
        { category: 'family_history', topic: 'Heart disease in the family' },
      ],
      withheldTopics: ['Alcohol'],
      coverage: { found: 2, total: 6 },
      communication: { acts: { open_question: 2, empathy: 1, closed_question: 0 }, jargonTerms: ['dyspnoea'], interruptions: 1 },
      emotion: {
        start: { trust: 0.3, anxiety: 0.6, openness: 0.25 },
        end: { trust: 0.55, anxiety: 0.4, openness: 0.5 },
        endLabel: 'relieved',
        timeline: [
          { seq: 1, trust: 0.35, anxiety: 0.58, openness: 0.3 },
          { seq: 2, trust: 0.45, anxiety: 0.5, openness: 0.4 },
          { seq: 3, trust: 0.55, anxiety: 0.4, openness: 0.5 },
        ],
      },
      tips: [
        { title: 'Ask open questions first', detail: 'Start broad (for example "Tell me more") before you narrow down.', tone: 'improve' },
        { title: 'You named the worry', detail: 'Naming the feeling helped the patient open up.', tone: 'good' },
      ],
    },
    notes: [{ id: 'n1', title: 'Red flags', text: 'Ask about onset\nand radiation', color: 'yellow', x: 10, y: 10 }],
    symptoms: [{ id: 's1', label: 'Left temporal (temple): throbbing pain', detail: 'Patient told me · Severity: 7/10' }],
    transcript: [
      { role: 'student', text: 'What brings you in today?', interrupted: false },
      { role: 'patient', text: 'Honestly, it’s probably nothing.', interrupted: true },
    ],
    ...overrides,
  };
}

/** `count` alternating lines, long enough to wrap. */
export function longTranscript(count: number): TranscriptLine[] {
  return Array.from({ length: count }, (_, index) => ({
    role: index % 2 === 0 ? ('student' as const) : ('patient' as const),
    text: `Line ${index + 1}: could you tell me a little more about how this has been affecting your days, your sleep and your work lately?`,
    interrupted: false,
  }));
}
