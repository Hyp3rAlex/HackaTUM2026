import {
  type BiographyItem,
  type CaseSummaryView,
  type ClinicalFact,
  type DisclosureRule,
  type Lay,
  type Persona,
  type Topic,
  VipCase,
} from '@vip/shared';
import { containsTerm } from './text';

export class CaseValidationError extends Error {
  constructor(
    readonly caseId: string,
    readonly issues: string[],
  ) {
    super(`Case "${caseId}" is invalid:\n- ${issues.join('\n- ')}`);
    this.name = 'CaseValidationError';
  }
}

/** A validated case with lookup indexes. Deeply frozen: the medical truth cannot be mutated. */
export interface LoadedCase {
  readonly data: VipCase;
  readonly factById: ReadonlyMap<string, ClinicalFact>;
  readonly ruleByFactId: ReadonlyMap<string, DisclosureRule>;
  readonly rulesByTopic: ReadonlyMap<string, readonly DisclosureRule[]>;
  readonly biographyByTopic: ReadonlyMap<string, readonly BiographyItem[]>;
  readonly topicByKey: ReadonlyMap<string, Topic>;
  readonly personaById: ReadonlyMap<string, Persona>;
  /** Facts the patient can talk about at the interview date. */
  readonly disclosableFactIds: ReadonlySet<string>;
}

export function isDisclosable(fact: ClinicalFact): boolean {
  return fact.availability === 'before_interview' && fact.knownToPatient;
}

/** Wording for a persona, falling back to `default`. Undefined when neither exists. */
export function layFor(lay: Lay | undefined, personaId: string): string | undefined {
  if (!lay) return undefined;
  return lay[personaId] ?? lay.default;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** Parse and cross-validate a case. Throws `CaseValidationError` listing every problem found. */
export function parseCase(input: unknown): LoadedCase {
  const parsed = VipCase.safeParse(input);
  if (!parsed.success) {
    const id =
      typeof input === 'object' && input !== null
        ? String((input as { clinical?: { caseId?: unknown } }).clinical?.caseId ?? 'unknown')
        : 'unknown';
    throw new CaseValidationError(
      id,
      parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    );
  }
  const data = parsed.data;
  const { clinical, interview } = data;
  const issues: string[] = [];

  const factById = new Map<string, ClinicalFact>();
  for (const fact of clinical.facts) {
    if (factById.has(fact.id)) issues.push(`duplicate fact id "${fact.id}"`);
    factById.set(fact.id, fact);
  }

  const topicByKey = new Map<string, Topic>();
  for (const topic of interview.topics) {
    if (topicByKey.has(topic.key)) issues.push(`duplicate topic "${topic.key}"`);
    topicByKey.set(topic.key, topic);
    for (const cue of topic.cues) {
      if (cue !== cue.toLowerCase()) issues.push(`topic "${topic.key}": cue "${cue}" must be lower-case`);
    }
  }
  for (const topic of interview.topics) {
    for (const key of topic.expands) {
      if (!topicByKey.has(key)) issues.push(`topic "${topic.key}": expands unknown topic "${key}"`);
    }
  }

  const personaById = new Map<string, Persona>();
  for (const persona of interview.personas) {
    if (personaById.has(persona.id)) issues.push(`duplicate persona "${persona.id}"`);
    if (persona.id === 'default') issues.push('persona id "default" is reserved');
    personaById.set(persona.id, persona);
  }

  const ruleByFactId = new Map<string, DisclosureRule>();
  const rulesByTopic = new Map<string, DisclosureRule[]>();
  for (const rule of interview.rules) {
    const where = `rule for "${rule.factId}"`;
    const fact = factById.get(rule.factId);
    if (!fact) {
      issues.push(`${where}: no such clinical fact`);
      continue;
    }
    if (ruleByFactId.has(rule.factId)) issues.push(`${where}: more than one rule`);
    ruleByFactId.set(rule.factId, rule);
    if (!isDisclosable(fact)) {
      issues.push(`${where}: fact is not disclosable (future-dated or unknown to the patient) and must not have a rule`);
    }
    for (const topicKey of rule.topics) {
      if (!topicByKey.has(topicKey)) issues.push(`${where}: unknown topic "${topicKey}"`);
      const list = rulesByTopic.get(topicKey) ?? [];
      list.push(rule);
      rulesByTopic.set(topicKey, list);
    }
    for (const persona of interview.personas) {
      if (!layFor(rule.lay, persona.id)) issues.push(`${where}: no wording for persona "${persona.id}" and no default`);
    }
    const wordings = [rule.lay, rule.vague, rule.deflection, rule.repeat];
    for (const key of wordings.flatMap((lay) => Object.keys(lay ?? {}))) {
      if (key !== 'default' && !personaById.has(key)) issues.push(`${where}: wording for unknown persona "${key}"`);
    }
    if (rule.mode === 'needs_trust') {
      if (rule.minTrust === undefined) issues.push(`${where}: needs_trust requires minTrust`);
      for (const persona of interview.personas) {
        const deflection = layFor(rule.deflection, persona.id);
        if (!deflection) {
          issues.push(`${where}: needs_trust requires a deflection for persona "${persona.id}"`);
          continue;
        }
        // A deflection must dodge the question, not give the fact away.
        const leaked = rule.leakTerms.find((term) => containsTerm(deflection, term));
        if (leaked) issues.push(`${where}: deflection for "${persona.id}" contains leak term "${leaked}"`);
      }
    } else if (rule.minTrust !== undefined) {
      issues.push(`${where}: minTrust is only valid with mode needs_trust`);
    }
    for (const [personaKey, vague] of Object.entries(rule.vague ?? {})) {
      const leaked = rule.leakTerms.find((term) => containsTerm(vague, term));
      if (leaked) issues.push(`${where}: vague answer for "${personaKey}" contains leak term "${leaked}"`);
    }
  }

  for (const fact of clinical.facts) {
    if (isDisclosable(fact) && !ruleByFactId.has(fact.id)) {
      issues.push(`fact "${fact.id}" is disclosable but has no disclosure rule`);
    }
  }

  const biographyByTopic = new Map<string, BiographyItem[]>();
  for (const item of interview.biography) {
    for (const topicKey of item.topics) {
      if (!topicByKey.has(topicKey)) issues.push(`biography "${item.id}": unknown topic "${topicKey}"`);
      const list = biographyByTopic.get(topicKey) ?? [];
      list.push(item);
      biographyByTopic.set(topicKey, list);
    }
    for (const persona of interview.personas) {
      if (!layFor(item.lay, persona.id)) issues.push(`biography "${item.id}": no wording for persona "${persona.id}"`);
    }
  }

  // Examinations: what the patient can show on request. The same for every persona.
  const seenIntents = new Set<string>();
  for (const examination of interview.examinations) {
    const where = `examination "${examination.intent}"`;
    if (seenIntents.has(examination.intent)) issues.push(`${where}: defined more than once`);
    seenIntents.add(examination.intent);
    if (examination.intent === 'stop_examination') issues.push(`${where}: is built in and cannot be redefined`);
    if (!examination.gesture && !examination.camera) issues.push(`${where}: needs a gesture or a camera view`);
    if (examination.gesture === 'rest') issues.push(`${where}: "rest" is not something to show`);
    const pointsAtBody = examination.gesture === 'touch-head-left' || examination.gesture === 'touch-head-right';
    // A hand on one side of the head states where it hurts, so it must hang on the fact that says so.
    if ((pointsAtBody || examination.intent === 'show_pain_location') && !examination.factId) {
      issues.push(`${where}: a gesture that shows a location needs the factId of that location`);
    }
    if (examination.factId !== undefined) {
      const rule = ruleByFactId.get(examination.factId);
      if (!rule) issues.push(`${where}: no disclosure rule for fact "${examination.factId}"`);
      for (const [personaKey, text] of Object.entries(examination.lay)) {
        // What is said while showing must not be more specific than the fact's own wording allows.
        const leaked = interview.rules.find((other) => other.factId !== examination.factId && other.leakTerms.some((term) => containsTerm(text, term)));
        if (leaked) issues.push(`${where}: wording for "${personaKey}" gives away fact "${leaked.factId}"`);
      }
    }
    for (const persona of interview.personas) {
      if (!layFor(examination.lay, persona.id)) issues.push(`${where}: no wording for persona "${persona.id}" and no default`);
    }
    for (const key of Object.keys(examination.lay)) {
      if (key !== 'default' && !personaById.has(key)) issues.push(`${where}: wording for unknown persona "${key}"`);
    }
  }

  // Nothing the patient can say may contain a forbidden clinical term.
  const spoken: [string, string][] = [];
  for (const examination of interview.examinations) {
    for (const text of Object.values(examination.lay)) spoken.push([`examination "${examination.intent}"`, text]);
  }
  for (const rule of interview.rules) {
    for (const lay of [rule.lay, rule.vague, rule.deflection, rule.repeat]) {
      for (const text of Object.values(lay ?? {})) spoken.push([`rule "${rule.factId}"`, text]);
    }
  }
  for (const item of interview.biography) for (const text of Object.values(item.lay)) spoken.push([`biography "${item.id}"`, text]);
  for (const persona of interview.personas) {
    const lines = [
      persona.openingLine,
      ...persona.unknownReplies,
      ...persona.clarifyReplies,
      ...persona.injectionReplies,
      ...persona.acknowledgements,
      ...persona.greetingReplies,
      ...persona.styleExamples,
      ...persona.thinkingFillers,
      ...(persona.profile ? [persona.profile] : []),
      ...persona.asides.flatMap((aside) => aside.lines),
    ];
    for (const text of lines) spoken.push([`persona "${persona.id}"`, text]);
  }
  for (const [where, text] of spoken) {
    const term = interview.forbiddenTerms.find((forbidden) => containsTerm(text, forbidden));
    if (term) issues.push(`${where}: wording "${text}" contains forbidden term "${term}"`);
  }

  if (issues.length > 0) throw new CaseValidationError(clinical.caseId, issues);

  const disclosableFactIds = new Set(clinical.facts.filter(isDisclosable).map((fact) => fact.id));
  return {
    data: deepFreeze(data),
    factById,
    ruleByFactId,
    rulesByTopic,
    biographyByTopic,
    topicByKey,
    personaById,
    disclosableFactIds,
  };
}

/** The only view of a case the student interface may receive. Unlisted personalities only on request. */
export function toCaseSummaryView(loaded: LoadedCase, includeUnlisted = false): CaseSummaryView {
  const { clinical, interview } = loaded.data;
  return {
    caseId: clinical.caseId,
    // The clinical title can give the case away, so students see a neutral one.
    title: clinical.displayTitle ?? `${clinical.patient.name}, ${clinical.patient.age}`,
    setting: clinical.setting,
    patient: { name: clinical.patient.name, age: clinical.patient.age, sex: clinical.patient.sex },
    personas: interview.personas
      .filter((persona) => persona.listed || includeUnlisted)
      .map(({ id, label, description, difficulty }) => ({ id, label, description, ...(difficulty ? { difficulty } : {}) })),
    ...(loaded.data.historyId ? { historyId: loaded.data.historyId } : {}),
    reviewStatus: clinical.review.status,
  };
}
