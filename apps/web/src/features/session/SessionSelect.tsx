import type { CaseSummaryView, HealthView } from '@vip/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../../api/client';
import { ArrowIcon, CheckIcon } from '../../app/icons';
import { ModeBadge } from './ModeBadge';

interface Props {
  startError: string | null;
  /** Called synchronously from the click, so audio is allowed to start. */
  onStart: (caseSummary: CaseSummaryView, personaId: string, health: HealthView | null) => void;
}

type Load =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; cases: CaseSummaryView[]; health: HealthView | null; healthError: string | null };

export function SessionSelect({ startError, onStart }: Props) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [personaId, setPersonaId] = useState<string | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    setLoad({ status: 'loading' });
    Promise.allSettled([api.health(abort.signal), api.listCases(abort.signal)]).then(([health, cases]) => {
      if (abort.signal.aborted) return;
      if (cases.status === 'rejected') {
        setLoad({ status: 'error', message: describeError(cases.reason) });
        return;
      }
      setLoad({
        status: 'ready',
        cases: cases.value,
        health: health.status === 'fulfilled' ? health.value : null,
        healthError: health.status === 'rejected' ? describeError(health.reason) : null,
      });
    });
    return () => abort.abort();
  }, [attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  const cases = load.status === 'ready' ? load.cases : [];
  const selectedCase = cases.find((item) => item.caseId === caseId) ?? cases[0] ?? null;
  const selectedPersona =
    selectedCase?.personas.find((persona) => persona.id === personaId) ?? selectedCase?.personas[0] ?? null;
  const health = load.status === 'ready' ? load.health : null;

  return (
    <div className="shell">
      <header className="topbar glass">
        <span className="brand-mark" aria-hidden="true">
          VIP
        </span>
        <span className="topbar-title">Virtual Interview Patient</span>
        <div className="topbar-right">
          <ModeBadge mode={health?.mode ?? null} />
        </div>
      </header>

      <main className="welcome glass">
        <p className="eyebrow">History-taking practice</p>
        <h1 className="welcome-title">Meet your patient</h1>
        <p className="lead">
          Interview a simulated patient by voice or text. What they tell you depends on what you ask and how you ask
          it. Afterwards you get a summary of what you found and what you missed.
        </p>

        {load.status === 'loading' ? (
          <p className="muted" aria-busy="true">
            Loading cases…
          </p>
        ) : null}

        {load.status === 'error' ? (
          <section className="notice notice--error notice--block" role="alert" data-testid="load-error">
            <div>
              <h2>The simulation server cannot be reached</h2>
              <p>{load.message}</p>
            </div>
            <button type="button" className="btn btn--pill" onClick={retry}>
              Try again
            </button>
          </section>
        ) : null}

        {load.status === 'ready' ? (
          <>
            {load.healthError ? (
              <p className="notice notice--warning" role="status">
                Server status unknown: {load.healthError}
              </p>
            ) : null}
            {health && health.mode === 'mock' && !health.capabilities.localTts ? (
              <p className="notice notice--info" role="status">
                Local speech synthesis is not installed on the server — the patient will reply in text.
              </p>
            ) : null}

            {cases.length === 0 ? (
              <p>No cases are available on the server.</p>
            ) : (
              <>
                <section className="field" aria-labelledby="case-heading">
                  <h2 id="case-heading" className="field-label">
                    Case
                  </h2>
                  <div className="choice-list" role="radiogroup" aria-labelledby="case-heading">
                    {cases.map((item) => {
                      const checked = item.caseId === selectedCase?.caseId;
                      return (
                        <button
                          key={item.caseId}
                          type="button"
                          role="radio"
                          aria-checked={checked}
                          className={`choice choice--case${checked ? ' choice--selected' : ''}`}
                          data-testid={`case-card-${item.caseId}`}
                          onClick={() => {
                            setCaseId(item.caseId);
                            setPersonaId(null);
                          }}
                        >
                          <span className="choice-body">
                            <span className="choice-title">
                              {item.patient.name}, {item.patient.age}
                            </span>
                            <span className="choice-text">{item.setting}</span>
                          </span>
                          {item.reviewStatus === 'draft' ? (
                            <span className="tag tag--draft" data-testid="draft-note">
                              Synthetic · pending medical review
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {selectedCase ? (
                  <section className="field" aria-labelledby="persona-heading">
                    <h2 id="persona-heading" className="field-label">
                      Personality
                    </h2>
                    <div className="choice-list choice-list--columns" role="radiogroup" aria-labelledby="persona-heading">
                      {selectedCase.personas.map((persona) => {
                        const checked = persona.id === selectedPersona?.id;
                        return (
                          <button
                            key={persona.id}
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            className={`choice${checked ? ' choice--selected' : ''}`}
                            data-testid={`persona-card-${persona.id}`}
                            onClick={() => setPersonaId(persona.id)}
                          >
                            <span className="choice-body">
                              <span className="choice-title">{persona.label}</span>
                              <span className="choice-text">{persona.description}</span>
                            </span>
                            {checked ? <CheckIcon /> : null}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ) : null}

                {startError ? (
                  <p className="notice notice--error" role="alert" data-testid="start-error">
                    {startError}
                  </p>
                ) : null}

                <div className="start-row">
                  <button
                    type="button"
                    className="btn btn--primary btn--large btn--pill"
                    data-testid="start-consultation"
                    disabled={!selectedCase || !selectedPersona}
                    onClick={() => {
                      if (selectedCase && selectedPersona) onStart(selectedCase, selectedPersona.id, health);
                    }}
                  >
                    Start consultation
                    <ArrowIcon />
                  </button>
                  <span className="muted">Turns on sound. The microphone is optional.</span>
                </div>
              </>
            )}
          </>
        ) : null}
      </main>

      <p className="disclosure">
        The patient, voice and face are AI-generated. Educational simulation, not medical advice.
      </p>
    </div>
  );
}
