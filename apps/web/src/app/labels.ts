import type { EmotionLabel, FactCategory } from '@vip/shared';
import type { AvatarActivity } from '../providers/types';

export const CATEGORY_LABELS: Record<FactCategory, string> = {
  presenting_complaint: 'Presenting complaint',
  associated_symptoms: 'Associated symptoms',
  past_history: 'Past medical history',
  medication: 'Medication',
  allergy: 'Allergies',
  social_history: 'Social history',
  family_history: 'Family history',
  ideas_concerns_expectations: 'Ideas, concerns and expectations',
};

export const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS) as FactCategory[];

export const EMOTION_LABELS: Record<EmotionLabel, string> = {
  neutral: 'Neutral',
  guarded: 'Guarded',
  worried: 'Worried',
  scared: 'Scared',
  relieved: 'Relieved',
};

export const ACTIVITY_LABELS: Record<AvatarActivity, string> = {
  idle: 'Idle',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
};

/** `open_question` -> `Open question`. */
export function humanise(key: string): string {
  const words = key.replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
}
