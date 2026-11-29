import type { SummaryView } from '@vip/shared';

/**
 * Feedback for the student, computed from the turn log with fixed rules (no model), so it is
 * explainable and the same every time. At most four tips, most important first.
 */

export interface CoachingInput {
  /** How often each communication act was used. */
  acts: Record<string, number>;
  jargon: string[];
  interruptions: number;
  /** Topics the patient held back because trust was too low. */
  withheld: string[];
  /** Topics where only the vague first answer was heard. */
  partial: string[];
  studentTurns: number;
}

type Tip = SummaryView['tips'][number];

const list = (items: string[]) => items.slice(0, 3).join(', ') + (items.length > 3 ? ' …' : '');

export function coachingTips(input: CoachingInput, max = 4): Tip[] {
  const count = (act: string) => input.acts[act] ?? 0;
  const open = count('open_question');
  const closed = count('closed_question');
  const tips: Tip[] = [];
  const improve = (title: string, detail: string) => tips.push({ title, detail, tone: 'improve' });

  if (count('dismissive') > 0) {
    improve('Stay patient and respectful', 'Rushing or blaming the patient made them close up and share less. Their trust dropped each time.');
  }
  if (input.withheld.length > 0) {
    improve(
      'Build trust, then come back',
      `The patient held back on: ${list(input.withheld)}. Some things are only shared once the patient trusts you; acknowledge their feelings first, then ask again.`,
    );
  }
  if (input.jargon.length > 0) {
    improve('Use plain words', `You used medical terms the patient does not know: ${list(input.jargon)}. Say "short of breath", not "dyspnoea".`);
  }
  if (open + closed >= 4 && open / (open + closed) < 0.3) {
    improve(
      'Ask more open questions',
      `Only ${open} of your ${open + closed} questions were open. Start topics with "Tell me about…" or "How…"; patients say more when invited to talk.`,
    );
  }
  if (input.partial.length > 0) {
    improve('Follow up on vague answers', `You only got a vague answer about: ${list(input.partial)}. Follow up with "Tell me more" or "What do you mean?" to get the real answer.`);
  }
  if (count('empathy') === 0 && input.studentTurns >= 3) {
    improve('Acknowledge feelings', 'A short "That sounds worrying" or "Take your time" builds trust. You did not acknowledge the patient\'s feelings.');
  }
  if (input.interruptions > 0) {
    improve('Let the patient finish', `You spoke over the patient ${input.interruptions === 1 ? 'once' : `${input.interruptions} times`}. Facts in an interrupted answer were not heard.`);
  }
  if (count('multiple_questions') >= 2) {
    improve('One question at a time', 'Several questions in one breath make the patient anxious, and they only answer part of them.');
  }
  if (count('summarising') === 0 && input.studentTurns >= 6) {
    improve('Summarise before you close', 'Repeating back what you heard ("So it comes on with the stairs…") checks understanding and shows you listened.');
  }

  if (tips.length === 0 && input.studentTurns > 0) {
    tips.push({ title: 'Good communication', detail: 'Open questions, plain language and empathy. Keep it up, and check that you covered every part of the history.', tone: 'good' });
  }
  return tips.slice(0, max);
}
