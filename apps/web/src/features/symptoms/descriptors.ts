/**
 * Symptom descriptors and the question builder. Pure; knows nothing about any case.
 */
import type { AnatomicalRegion } from './regions';

export type DescriptorGroup = 'pain' | 'other';

export type DescriptorId =
  | 'sharp'
  | 'aching'
  | 'throbbing'
  | 'burning'
  | 'stabbing'
  | 'pressure'
  | 'cramping'
  | 'shooting'
  | 'tingling'
  | 'numbness'
  | 'weakness'
  | 'tremor'
  | 'swelling'
  | 'tenderness'
  | 'other'
  | 'unknown';

export interface SymptomDescriptor {
  id: DescriptorId;
  group: DescriptorGroup;
  /** Full label, e.g. "Pressure / tightness". */
  label: string;
  /** Short lines for a ring segment. */
  ring: readonly string[];
  /** How the finding reads in a note, e.g. "Throbbing pain". */
  summary: string;
  /** The tail of a closed question; `null` when a closed question makes no sense. */
  closed: ((phrase: string) => string) | null;
}

const pain = (id: DescriptorId, label: string, asWhat: string, ring: readonly string[] = [label]): SymptomDescriptor => ({
  id,
  group: 'pain',
  label,
  ring,
  summary: `${label} pain`,
  closed: (phrase) => `Would you describe the pain ${phrase} as ${asWhat}?`,
});

const other = (id: DescriptorId, label: string, summary: string, closed: SymptomDescriptor['closed'], ring: readonly string[] = [label]): SymptomDescriptor => ({
  id,
  group: 'other',
  label,
  ring,
  summary,
  closed,
});

export const DESCRIPTORS: readonly SymptomDescriptor[] = [
  pain('sharp', 'Sharp', 'sharp'),
  pain('aching', 'Aching', 'aching'),
  pain('throbbing', 'Throbbing', 'throbbing'),
  pain('burning', 'Burning', 'burning'),
  pain('stabbing', 'Stabbing', 'stabbing'),
  pain('pressure', 'Pressure / tightness', 'a feeling of pressure or tightness', ['Pressure /', 'tightness']),
  pain('cramping', 'Cramping', 'cramping'),
  pain('shooting', 'Shooting / electric', 'shooting or electric', ['Shooting /', 'electric']),
  other('tingling', 'Tingling', 'Tingling', (phrase) => `Do you have any tingling ${phrase}?`),
  other('numbness', 'Numbness', 'Numbness', (phrase) => `Do you have any numbness ${phrase}?`),
  other('weakness', 'Weakness', 'Weakness', (phrase) => `Have you noticed any weakness ${phrase}?`),
  other('tremor', 'Tremor', 'Tremor', (phrase) => `Have you noticed any trembling or shaking ${phrase}?`),
  other('swelling', 'Swelling', 'Swelling', (phrase) => `Have you noticed any swelling ${phrase}?`),
  other('tenderness', 'Tenderness', 'Tenderness', (phrase) => `Is there any tenderness ${phrase} when it is touched?`),
  other('other', 'Other', 'Other symptom', (phrase) => `Is there anything else you have noticed ${phrase}?`),
  other('unknown', 'Unknown / not assessed', 'Symptom not assessed', null, ['Unknown']),
];

const BY_ID: ReadonlyMap<string, SymptomDescriptor> = new Map(DESCRIPTORS.map((entry) => [entry.id, entry]));

export const PAIN_DESCRIPTORS: readonly SymptomDescriptor[] = DESCRIPTORS.filter((entry) => entry.group === 'pain');
export const OTHER_DESCRIPTORS: readonly SymptomDescriptor[] = DESCRIPTORS.filter((entry) => entry.group === 'other');

export const DESCRIPTOR_GROUP_LABEL: Record<DescriptorGroup, string> = { pain: 'Pain quality', other: 'Other symptoms' };

export function isDescriptorId(value: unknown): value is DescriptorId {
  return typeof value === 'string' && BY_ID.has(value);
}

export function getDescriptor(id: DescriptorId): SymptomDescriptor {
  const found = BY_ID.get(id);
  if (!found) throw new Error(`Unknown descriptor: ${id}`);
  return found;
}

export type QuestionKind = 'open' | 'closed';

/** Whether a closed (leading) variant exists for this descriptor. */
export function hasClosedQuestion(descriptor: SymptomDescriptor): boolean {
  return descriptor.closed !== null;
}

/**
 * A natural question for the patient. The open form never names the descriptor, so it does not
 * lead; the closed form does. Where no closed form exists the open one is returned.
 */
export function buildQuestion(region: Pick<AnatomicalRegion, 'patientPhrase'>, descriptor: SymptomDescriptor, kind: QuestionKind): string {
  const phrase = region.patientPhrase;
  if (kind === 'closed' && descriptor.closed) return descriptor.closed(phrase);
  return descriptor.group === 'pain' ? `How would you describe the pain ${phrase}?` : `Can you tell me what you have been noticing ${phrase}?`;
}
