/**
 * Student observations for the Symptom Atlas: types, a pure reducer, text export and
 * sessionStorage persistence. An observation is the student's own documentation. It never changes
 * the case and earns no score. It is handed in with the notes when the consultation ends.
 */
import { type DocumentedSymptom, MAX_DOCUMENTED_SYMPTOMS } from '@vip/shared';
import { getDescriptor, isDescriptorId, type DescriptorId } from './descriptors';
import { getRegion, isRegionId, type AnatomicalRegionId } from './regions';

/** The atlas only ever creates `student-entered`; the other two are reserved for later sources. */
export type ObservationSource = 'student-entered' | 'patient-reported' | 'examination-finding';

/** `null` means "not assessed". It is deliberately not 0, which is a real answer ("no pain"). */
export type Severity = number | null;

export interface SocratesDetails {
  site: string;
  onset: string;
  character: string;
  radiation: string;
  associated: string;
  timing: string;
  exacerbating: string;
  relieving: string;
  severity: Severity;
  note: string;
  uncertain: boolean;
}

export interface SymptomObservation {
  id: string;
  regionId: AnatomicalRegionId;
  descriptorId: DescriptorId;
  source: ObservationSource;
  /** The student's own mark that the patient said this. It is still the student's entry. */
  patientTold: boolean;
  createdAt: number;
  details: SocratesDetails;
}

export function defaultDetails(regionId: AnatomicalRegionId, descriptorId: DescriptorId): SocratesDetails {
  return {
    site: getRegion(regionId).label,
    onset: '',
    character: getDescriptor(descriptorId).label,
    radiation: '',
    associated: '',
    timing: '',
    exacerbating: '',
    relieving: '',
    severity: null,
    note: '',
    uncertain: false,
  };
}

/** A new student-entered observation. `id` and `now` are injected so this stays pure. */
export function createObservation(id: string, regionId: AnatomicalRegionId, descriptorId: DescriptorId, now: number): SymptomObservation {
  return { id, regionId, descriptorId, source: 'student-entered', patientTold: false, createdAt: now, details: defaultDetails(regionId, descriptorId) };
}

export type ObservationAction =
  | { type: 'add'; observation: SymptomObservation }
  | { type: 'update'; id: string; patch: Partial<Pick<SymptomObservation, 'patientTold'>>; details?: Partial<SocratesDetails> }
  | { type: 'remove'; id: string }
  | { type: 'clear' };

export function normaliseSeverity(value: unknown): Severity {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(10, Math.max(0, Math.round(value)));
}

export function observationsReducer(state: readonly SymptomObservation[], action: ObservationAction): readonly SymptomObservation[] {
  switch (action.type) {
    case 'add':
      return state.some((entry) => entry.id === action.observation.id) ? state : [...state, action.observation];
    case 'update':
      return state.map((entry) => {
        if (entry.id !== action.id) return entry;
        const details = action.details ? { ...entry.details, ...action.details } : entry.details;
        if (action.details && 'severity' in action.details) details.severity = normaliseSeverity(action.details.severity);
        return { ...entry, ...action.patch, details };
      });
    case 'remove':
      return state.filter((entry) => entry.id !== action.id);
    case 'clear':
      return [];
  }
}

const SOURCE_LABEL: Record<ObservationSource, string> = {
  'student-entered': 'student-entered',
  'patient-reported': 'patient-reported',
  'examination-finding': 'examination finding',
};

export function severityText(severity: Severity): string {
  return severity === null ? 'not assessed' : `${severity}/10`;
}

/** What the student documented, as it is handed in and shown after the consultation. */
export function documentedSymptoms(storageKey: string, storage?: StorageLike | null): DocumentedSymptom[] {
  return loadObservations(storageKey, storage).slice(0, MAX_DOCUMENTED_SYMPTOMS).map(toDocumentedSymptom);
}

export function toDocumentedSymptom(observation: SymptomObservation): DocumentedSymptom {
  const { details } = observation;
  const descriptor = getDescriptor(observation.descriptorId);
  const site = details.site.trim() || getRegion(observation.regionId).label;
  const character = details.character.trim();
  const detail = [
    observation.patientTold ? 'Patient told me' : '',
    details.uncertain ? 'Uncertain' : '',
    character && character !== descriptor.label ? `Character: ${character}` : '',
    details.severity === null ? '' : `Severity: ${severityText(details.severity)}`,
    ...textFields(details),
    details.note.trim() ? `Note: ${details.note.trim()}` : '',
  ].filter(Boolean);
  return { id: observation.id.slice(0, 64), label: `${site}: ${descriptor.summary.toLowerCase()}`.slice(0, 200), detail: detail.join(' · ').slice(0, 2000) };
}

function textFields(details: SocratesDetails): string[] {
  const fields: [string, string][] = [
    ['Onset', details.onset],
    ['Radiation', details.radiation],
    ['Associated symptoms', details.associated],
    ['Timing', details.timing],
    ['Exacerbating factors', details.exacerbating],
    ['Relieving factors', details.relieving],
  ];
  return fields.flatMap(([name, value]) => (value.trim() ? [`${name}: ${value.trim()}`] : []));
}

/** One line for a note or an export. States the source so it never reads as a confirmed fact. */
export function observationToText(observation: SymptomObservation): string {
  const { details } = observation;
  const marks = [SOURCE_LABEL[observation.source]];
  if (observation.patientTold) marks.push('patient told me');
  if (details.uncertain) marks.push('uncertain');
  const site = details.site.trim() || getRegion(observation.regionId).label;
  const parts = [`${site}: ${getDescriptor(observation.descriptorId).summary.toLowerCase()} (${marks.join(', ')})`];
  const character = details.character.trim();
  if (character && character !== getDescriptor(observation.descriptorId).label) parts.push(`Character: ${character}`);
  parts.push(...textFields(details));
  parts.push(`Severity: ${severityText(details.severity)}`);
  if (details.note.trim()) parts.push(`Note: ${details.note.trim()}`);
  return `- ${parts.join('. ')}.`.replace(/\.\./g, '.');
}

/** Plain text for notes and exports. Empty string when nothing was documented. */
export function observationsToText(observations: readonly SymptomObservation[]): string {
  if (observations.length === 0) return '';
  return ['Symptom observations (documented by the student, not verified):', ...observations.map(observationToText)].join('\n');
}

// ---- persistence ------------------------------------------------------------------------------

const STORAGE_PREFIX = 'sentia.symptoms.';
const SOURCES: readonly ObservationSource[] = ['student-entered', 'patient-reported', 'examination-finding'];
const text = (value: unknown, limit = 600): string => (typeof value === 'string' ? value.slice(0, limit) : '');

/** Accepts only well-formed entries; anything else is dropped rather than trusted. */
export function parseObservations(raw: unknown): SymptomObservation[] {
  if (!Array.isArray(raw)) return [];
  const result: SymptomObservation[] = [];
  for (const item of raw.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    if (typeof entry.id !== 'string' || !isRegionId(entry.regionId) || !isDescriptorId(entry.descriptorId)) continue;
    const details = (entry.details && typeof entry.details === 'object' ? entry.details : {}) as Record<string, unknown>;
    const base = defaultDetails(entry.regionId, entry.descriptorId);
    result.push({
      id: entry.id,
      regionId: entry.regionId,
      descriptorId: entry.descriptorId,
      source: SOURCES.includes(entry.source as ObservationSource) ? (entry.source as ObservationSource) : 'student-entered',
      patientTold: entry.patientTold === true,
      createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
      details: {
        site: typeof details.site === 'string' ? text(details.site) : base.site,
        onset: text(details.onset),
        character: typeof details.character === 'string' ? text(details.character) : base.character,
        radiation: text(details.radiation),
        associated: text(details.associated),
        timing: text(details.timing),
        exacerbating: text(details.exacerbating),
        relieving: text(details.relieving),
        severity: normaliseSeverity(details.severity),
        note: text(details.note, 2000),
        uncertain: details.uncertain === true,
      },
    });
  }
  return result;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function sessionStore(): StorageLike | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function loadObservations(storageKey: string, storage: StorageLike | null = sessionStore()): SymptomObservation[] {
  try {
    const raw = storage?.getItem(STORAGE_PREFIX + storageKey);
    return raw ? parseObservations(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function saveObservations(storageKey: string, observations: readonly SymptomObservation[], storage: StorageLike | null = sessionStore()): void {
  try {
    storage?.setItem(STORAGE_PREFIX + storageKey, JSON.stringify(observations));
  } catch {
    // Private mode or a full quota: the observations simply live for this mount only.
  }
}
