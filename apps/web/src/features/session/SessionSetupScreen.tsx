import type { CaseSummaryView, HealthView } from '@vip/shared';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useCatalog } from '../../app/useCatalog';
import { EmptyState, Icon, SectionHeader, Skeleton, StatusBadge } from '../../ui';
import type { StartOptions } from '../consultation/controller';
import { formatDuration, splitFirstSentence } from '../progress/format';
import { CaseMonogram } from './CaseMonogram';
import { RadioCards } from './RadioCards';

interface Props {
  /** Fixed by the route (the sidebar entry): `#/practice` or `#/exam`. */
  purpose: StartOptions['purpose'];
  initialCaseId?: string;
  initialPersonaId?: string;
  /** Restores the candidate field when the screen comes back after a failed start. */
  initialCandidate?: string;
  startError: string | null;
  /** Called synchronously from the click, so audio is allowed to start. */
  onStart: (caseSummary: CaseSummaryView, personaId: string, health: HealthView | null, options: StartOptions) => void;
}

type Persona = CaseSummaryView['personas'][number];

/** One card: a person with one way of behaving. */
interface Choice {
  id: string;
  item: CaseSummaryView;
  persona: Persona;
}

const DIFFICULTY = {
  easy: { label: 'Easy', tone: 'success' },
  medium: { label: 'Medium', tone: 'brand' },
  hard: { label: 'Hard', tone: 'danger' },
} as const;
const DIFFICULTY_ORDER = ['easy', 'medium', 'hard'];

const rankOf = (persona: Persona): number => (persona.difficulty ? DIFFICULTY_ORDER.indexOf(persona.difficulty) : DIFFICULTY_ORDER.length);

function historyOf(item: CaseSummaryView): string {
  return item.historyId ?? item.caseId;
}

/** True when this patient shares the medical case with other people on the screen. */
function sharesCase(choice: Choice, cases: readonly CaseSummaryView[]): boolean {
  return cases.filter((item) => historyOf(item) === historyOf(choice.item)).length > 1;
}

/**
 * Every patient and personality. In practice the people who share one medical case come first, on
 * one row from easy to hard; every other patient is a case of their own and gets a row to
 * themselves, again from easy to hard. An exam keeps the server's order, so the letter gives
 * nothing away.
 */
function choicesFor(cases: readonly CaseSummaryView[], exam: boolean): Choice[] {
  const choices = cases.flatMap((item) => item.personas.map((persona) => ({ id: persona.id, item, persona })));
  if (exam) return choices;
  const histories = [...new Set(cases.map(historyOf))];
  const group = (choice: Choice) => (sharesCase(choice, cases) ? histories.indexOf(historyOf(choice.item)) : histories.length);
  return choices.sort((a, b) => group(a) - group(b) || rankOf(a.persona) - rankOf(b.persona));
}

const PRACTICE_STEPS = [
  'Talk to the patient by voice or text. What they share depends on what you ask and how you ask it.',
  'The patient’s mood is shown while you talk. You can reset and start over at any time.',
  'Afterwards you get a summary: what you found, what you missed, and tips on your communication. It is kept in your history, and you can download it.',
];

const EXAM_RULES = [
  'The timer starts when you begin. At zero the consultation is submitted.',
  'No mood display, and no reset.',
  'No coaching or summary, only a receipt. Your result goes to the instructor.',
];

export function SessionSetupScreen({ purpose, initialCaseId, initialPersonaId, initialCandidate, startError, onStart }: Props) {
  const { catalog, retry } = useCatalog();
  const [caseId, setCaseId] = useState<string | null>(initialCaseId ?? null);
  const [personaId, setPersonaId] = useState<string | null>(initialPersonaId ?? null);
  const [candidate, setCandidate] = useState(initialCandidate ?? '');
  const ids = useId();

  const exam = purpose === 'exam';
  const cases = catalog.status === 'ready' ? catalog.cases : [];
  const health = catalog.status === 'ready' ? catalog.health : null;
  const choices = choicesFor(cases, exam);
  const selected =
    choices.find(({ item, persona }) => item.caseId === caseId && persona.id === personaId) ??
    choices.find(({ item }) => item.caseId === caseId) ??
    choices[0] ??
    null;
  const selectedCase = selected?.item ?? null;
  const selectedPersona = selected?.persona ?? null;
  const pendingReview = cases.some((item) => item.reviewStatus === 'draft');
  const candidateMissing = exam && candidate.trim() === '';
  const blocked = !selectedCase || !selectedPersona || candidateMissing;
  /** With cases listed, the header sits in the left column so the brief can use the full height. */
  const withSteps = catalog.status === 'ready' && cases.length > 0;
  const header = (
    <SectionHeader
      eyebrow={exam ? 'Exam mode' : 'Practice'}
      title={exam ? 'Examination briefing' : 'Prepare your consultation'}
      description={
        exam
          ? 'A timed history-taking station with a simulated patient. Read the instructions, identify yourself, then begin.'
          : 'Choose a patient, then start. Take your time — nothing begins until you say so.'
      }
    />
  );

  return (
    <div className="page page--wide setup" data-purpose={purpose}>
      {withSteps ? null : header}

      {catalog.status === 'loading' ? (
        <div className="card">
          <Skeleton lines={4} label="Loading cases…" />
        </div>
      ) : null}

      {catalog.status === 'error' ? (
        <section className="notice notice--error notice--block" role="alert" data-testid="load-error">
          <div>
            <h2>The simulation server cannot be reached</h2>
            <p>{catalog.message}</p>
          </div>
          <button type="button" className="btn btn--pill" onClick={retry}>
            Try again
          </button>
        </section>
      ) : null}

      {catalog.status === 'ready' ? (
        <>
          {cases.length === 0 ? (
            <EmptyState icon="cases" title="No cases are available">
              The server did not list any cases, so a consultation cannot be started.
            </EmptyState>
          ) : (
            <div className="setup-layout">
              <div className="setup-steps">
                {header}
                {catalog.healthError ? (
                  <p className="notice notice--warning" role="status">
                    Server status unknown: {catalog.healthError}
                  </p>
                ) : null}
                {health && health.mode === 'mock' && !health.capabilities.localTts ? (
                  <p className="notice notice--info" role="status">
                    Local speech synthesis is not installed on the server — the patient will reply in text.
                  </p>
                ) : null}
                <Step
                  number={1}
                  id={`${ids}-patient`}
                  title={exam ? 'Choose the scenario' : 'Case selection'}
                  hint={
                    exam
                      ? 'The patient’s manner is part of the assessment, so the scenarios are not described.'
                      : undefined
                  }
                >
                  <RadioCards<Choice>
                    items={choices}
                    selectedId={selected?.id ?? null}
                    getId={(choice) => choice.id}
                    onSelect={(choice) => {
                      setCaseId(choice.item.caseId);
                      setPersonaId(choice.persona.id);
                    }}
                    labelledBy={`${ids}-patient`}
                    testIdPrefix="persona-card"
                    className="setup-cards setup-cards--columns setup-cards--patients"
                    cardClassName="setup-card--persona"
                    getCardClassName={exam ? undefined : (choice) => (sharesCase(choice, cases) ? undefined : 'setup-card--own-row')}
                    renderBefore={
                      exam
                        ? undefined
                        : (choice) => {
                            // A heading before the first card of each kind of row.
                            const at = choices.indexOf(choice);
                            const shared = sharesCase(choice, cases);
                            const previous = choices[at - 1];
                            if (shared && (!previous || historyOf(previous.item) !== historyOf(choice.item))) {
                              return (
                                <p className="setup-cards-label" data-testid="shared-case-label">
                                  Same medical case, different personalities
                                </p>
                              );
                            }
                            if (!shared && (!previous || sharesCase(previous, cases))) {
                              return (
                                <p className="setup-cards-label" data-testid="own-case-label">
                                  One medical case each
                                </p>
                              );
                            }
                            return null;
                          }
                    }
                  >
                    {({ item, persona }) => {
                      const index = choices.findIndex((choice) => choice.id === persona.id);
                      if (exam) {
                        return (
                          <>
                            <span className={`case-mono case-mono--small case-mono--${index % 4}`} aria-hidden="true">
                              {scenarioLetter(index)}
                            </span>
                            <span className="setup-card-body">
                              <span className="setup-card-title">{scenarioLabel(index)}</span>
                            </span>
                          </>
                        );
                      }
                      const [trait, practise] = splitFirstSentence(persona.description);
                      const difficulty = persona.difficulty ? DIFFICULTY[persona.difficulty] : null;
                      return (
                        <>
                          {/* People who share a medical case share the look of the initials. */}
                          <CaseMonogram caseId={historyOf(item)} name={item.patient.name} size="small" />
                          {difficulty ? <StatusBadge tone={difficulty.tone}>{difficulty.label}</StatusBadge> : null}
                          <span className="setup-card-body">
                            <span className="setup-card-title">
                              {item.patient.name}, {item.patient.age}
                            </span>
                            <span className="setup-card-trait">{persona.label}</span>
                            <span className="setup-card-text">{trait}</span>
                            {practise ? <span className="setup-card-text">{practise}</span> : null}
                          </span>
                        </>
                      );
                    }}
                  </RadioCards>
                  {pendingReview ? (
                    <div>
                      <StatusBadge tone="warning" icon="info" data-testid="draft-note">
                        Synthetic · pending medical review
                      </StatusBadge>
                    </div>
                  ) : null}
                </Step>

                {exam ? (
                  <Step number={2} id={`${ids}-candidate`} title="Identify yourself">
                    <label className="text-field setup-candidate">
                      <span className="field-label">Name or candidate number</span>
                      <input
                        type="text"
                        value={candidate}
                        maxLength={60}
                        autoComplete="off"
                        required
                        aria-describedby={`${ids}-candidate-hint`}
                        data-testid="candidate-input"
                        placeholder="e.g. A-1042"
                        onChange={(event) => setCandidate(event.target.value)}
                      />
                      <span id={`${ids}-candidate-hint`} className="setup-hint">
                        Shown to the instructor with your result. No account is created.
                      </span>
                    </label>
                  </Step>
                ) : null}
              </div>

              <aside className="setup-brief card" aria-labelledby={`${ids}-brief`}>
                {/* Practice and exam share one box size: each part is stacked over invisible copies of both
                    modes, so the box, the button and the footer sit in the same place on both pages. */}
                <Stacked render={(mode, ghost) => {
                  const isExam = mode === 'exam';
                  return (
                    <>
                      <div className="setup-step-head">
                        <span className="setup-step-number" aria-hidden="true">
                          {isExam ? 3 : 2}
                        </span>
                        <h2 id={ghost ? undefined : `${ids}-brief`}>{isExam ? 'Examination instructions' : 'How it works'}</h2>
                      </div>

                      <dl className="setup-facts">
                        {isExam ? (
                          <Fact label="Scenario" value={selected ? scenarioLabel(choices.indexOf(selected)) : '—'} />
                        ) : (
                          <Fact label="Patient" value={selectedCase ? `${selectedCase.patient.name}, ${selectedCase.patient.age}` : '—'} />
                        )}
                        <Fact label="Setting" value={selectedCase?.setting ?? '—'} />
                        {isExam ? null : <Fact label="Personality" value={selectedPersona?.label ?? '—'} />}
                        {isExam ? (
                          <Fact
                            label="Time allowed"
                            value={health?.exam ? formatDuration(health.exam.durationSec) : 'The timer is shown once the exam starts'}
                            testId={ghost ? undefined : 'exam-duration'}
                          />
                        ) : null}
                      </dl>

                      <ol className="setup-rules">
                        {(isExam ? EXAM_RULES : PRACTICE_STEPS).map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ol>
                    </>
                  );
                }} mode={purpose} />

                {startError ? (
                  <p className="notice notice--error" role="alert" data-testid="start-error">
                    {startError}
                  </p>
                ) : null}

                <button
                  type="button"
                  className="btn btn--primary btn--large btn--pill setup-start"
                  data-testid="start-consultation"
                  disabled={blocked}
                  aria-describedby={`${ids}-start-note`}
                  onClick={() => {
                    if (!selectedCase || !selectedPersona) return;
                    onStart(selectedCase, selectedPersona.id, health, { purpose, candidate: exam ? candidate.trim() : undefined });
                  }}
                >
                  {exam ? 'Begin examination' : 'Start consultation'}
                  <Icon name="arrowRight" size={18} />
                </button>

                <Stacked render={(mode, ghost) => {
                  const isExam = mode === 'exam';
                  return (
                    <>
                      <p id={ghost ? undefined : `${ids}-start-note`} className="setup-hint">
                        {(ghost ? isExam : candidateMissing) ? 'Enter your name or candidate number first. ' : ''}
                        Starting turns on sound. The microphone is optional.
                      </p>
                    </>
                  );
                }} mode={purpose} />

                {/* Stacked on its own, so the note above cannot push it around. */}
                <Stacked render={(mode) => {
                  const isExam = mode === 'exam';
                  return (
                    <>
                      <p className="setup-disclaimer">
                        <Icon name="info" size={16} />
                        <span>
                          Sentia is a practice tool. The patient is simulated and the case is synthetic.
                          {isExam ? ' This is a mock examination, not an accredited assessment.' : ''}
                        </span>
                      </p>
                    </>
                  );
                }} mode={purpose} />
              </aside>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

/** Exam mode names the personalities neutrally, so the manner is not given away before the talk. */
const scenarioLetter = (index: number): string => String.fromCharCode(65 + index);
const scenarioLabel = (index: number): string => `Scenario ${scenarioLetter(index)}`;

function Step({ number, id, title, hint, children }: { number: number; id: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="setup-step" aria-labelledby={id}>
      <div className="setup-step-head">
        <span className="setup-step-number" aria-hidden="true">
          {number}
        </span>
        <h2 id={id}>{title}</h2>
      </div>
      {hint ? <p className="setup-hint">{hint}</p> : null}
      {children}
    </section>
  );
}

/** Renders `render(mode)` for real, with invisible copies of both modes in the same grid cell, so the
 * cell is as tall as the longest of them and the layout below never moves between practice and exam. */
function Stacked({ mode, render }: { mode: StartOptions['purpose']; render: (mode: StartOptions['purpose'], ghost: boolean) => ReactNode }) {
  return (
    <div className="setup-stack">
      <div className="setup-stack-layer">{render(mode, false)}</div>
      {(['practice', 'exam'] as const).map((other) => (
        <div key={other} className="setup-stack-layer setup-stack-layer--ghost" aria-hidden="true" inert>
          {render(other, true)}
        </div>
      ))}
    </div>
  );
}

function Fact({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="setup-fact">
      <dt>{label}</dt>
      <dd data-testid={testId}>{value}</dd>
    </div>
  );
}
