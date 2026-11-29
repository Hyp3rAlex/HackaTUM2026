import type { CaseSummaryView } from '@vip/shared';
import type { HealthView } from '@vip/shared';
import { useCallback, useEffect, useRef } from 'react';
import type { StartOptions } from '../features/consultation/controller';
import { ConsultationRoom } from '../features/consultation/ConsultationRoom';
import { useConsultation } from '../features/consultation/useConsultation';
import { DashboardScreen } from '../features/dashboard/DashboardScreen';
import { ExamResultsScreen } from '../features/exams/ExamResultsScreen';
import { ExamSubmittedScreen } from '../features/exams/ExamSubmittedScreen';
import { CompareScreen } from '../features/instructor/CompareScreen';
import { InstructorScreen } from '../features/instructor/InstructorScreen';
import { RunHistoryScreen } from '../features/instructor/RunHistoryScreen';
import { ProgressScreen } from '../features/progress/ProgressScreen';
import { practiceHistory, useHistorySource, usePracticeHistory } from '../features/progress/history';
import { api } from '../api/client';
import { CaseLibraryScreen } from '../features/session/CaseLibraryScreen';
import { SessionSetupScreen } from '../features/session/SessionSetupScreen';
import { documentedSymptoms } from '../features/symptoms/observations';
import { SummaryScreen, type SummaryLink } from '../features/summary/SummaryScreen';
import { AppShell, EmptyState, type NavKey, Skeleton } from '../ui';
import { useCatalog } from './useCatalog';
import { type Route, reviewHref, setupHref, useHashRoute } from './useHashRoute';

const ROUTE_TITLES: Record<Route['name'], string> = {
  home: 'Overview',
  cases: 'Clinical cases',
  setup: 'Prepare a consultation',
  progress: 'My progress',
  review: 'Learning feedback',
  exams: 'Exam results',
  runs: 'Run history',
  compare: 'Compare personalities',
  instructor: 'Session analysis',
};

/** On navigation, name the page in the tab title and start reading at the content. */
function useRouteAnnouncement(route: Route): void {
  const title = route.name === 'setup' && route.purpose === 'exam' ? 'Examination briefing' : ROUTE_TITLES[route.name];
  const first = useRef(true);
  useEffect(() => {
    document.title = `${title} — Sentia`;
    if (first.current) {
      first.current = false;
      return;
    }
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [title, route.name]);
}

export function App() {
  const route = useHashRoute();
  useRouteAnnouncement(route);
  // Load the run history kept on the server for this browser's learner id.
  useEffect(() => {
    void practiceHistory.connect({ list: () => api.listRuns(), clear: () => api.clearRuns() });
  }, []);
  if (route.name === 'exams') {
    return (
      <AppShell area="instructor" active="exam-results">
        <ExamResultsScreen />
      </AppShell>
    );
  }
  if (route.name === 'compare') {
    return (
      <AppShell area="instructor" active="compare">
        <CompareScreen />
      </AppShell>
    );
  }
  if (route.name === 'runs') {
    return (
      <AppShell area="instructor" active="run-history">
        <RunHistoryScreen />
      </AppShell>
    );
  }
  if (route.name === 'instructor') {
    return (
      <AppShell area="instructor">
        {/* Keyed so a different session id gets a fresh poller. */}
        <InstructorScreen key={route.sessionId} sessionId={route.sessionId} />
      </AppShell>
    );
  }
  return <StudentApp route={route} />;
}

const NAV: Partial<Record<Route['name'], NavKey>> = { home: 'overview', cases: 'cases', progress: 'progress', review: 'progress' };

function StudentApp({ route }: { route: Exclude<Route, { name: 'exams' | 'runs' | 'compare' | 'instructor' }> }) {
  const { state, actions, stageRef } = useConsultation();
  const { catalog } = useCatalog();
  const history = usePracticeHistory();
  const source = useHistorySource();
  const mode = catalog.status === 'ready' ? (catalog.health?.mode ?? null) : null;

  // A finished practice consultation becomes a stored record and a route of its own, so the
  // feedback can be revisited and the browser's back button behaves. Exams are never stored.
  const saved = useRef<string | null>(null);
  useEffect(() => {
    const { summary, session, caseSummary } = state;
    if (state.phase !== 'ended' || !summary || !session || saved.current === summary.sessionId) return;
    saved.current = summary.sessionId;
    practiceHistory.add({
      version: 1,
      id: summary.sessionId,
      endedAt: new Date().toISOString(),
      caseId: session.case.caseId,
      personaId: session.persona.id,
      patientName: (caseSummary ?? session.case).patient.name,
      summary,
      notes: state.notes,
      symptoms: documentedSymptoms(summary.sessionId),
      transcript: state.transcript.filter((entry) => entry.text).map(({ role, text, interrupted }) => ({ role, text, interrupted })),
    });
    // The server stored the run when the consultation ended; this confirms it and picks up its copy.
    void practiceHistory.sync();
    // Hash first, so the setup screen does not flash before the summary appears.
    window.location.hash = reviewHref(summary.sessionId);
    actions.leave();
  }, [state, actions]);

  // An exam appears in the history as its receipt. The results stay with the instructor.
  const savedExam = useRef<string | null>(null);
  useEffect(() => {
    const { receipt, session, caseSummary } = state;
    if (state.phase !== 'ended' || !receipt || !session || savedExam.current === receipt.sessionId) return;
    savedExam.current = receipt.sessionId;
    practiceHistory.addExam({
      kind: 'exam',
      id: receipt.sessionId,
      endedAt: receipt.submittedAt,
      caseId: session.case.caseId,
      personaId: session.persona.id,
      patientName: (caseSummary ?? session.case).patient.name,
      persona: session.persona.label,
      notes: state.notes,
      symptoms: documentedSymptoms(receipt.sessionId),
      receipt,
    });
    void practiceHistory.sync();
  }, [state]);

  // The exam receipt stays until the candidate moves on: any navigation leaves it behind.
  const receiptRoute = useRef<string | null>(null);
  const routeKey = JSON.stringify(route);
  useEffect(() => {
    if (state.phase !== 'ended' || !state.receipt) {
      receiptRoute.current = null;
      return;
    }
    if (receiptRoute.current === null) receiptRoute.current = routeKey;
    else if (receiptRoute.current !== routeKey) actions.leave();
  }, [state.phase, state.receipt, routeKey, actions]);

  // The setup screen unmounts while the consultation starts. If the start fails it comes back, and
  // must come back with the same choices: they are written to the address, the candidate kept here.
  const candidate = useRef('');
  const start = useCallback(
    (selected: CaseSummaryView, personaId: string, health: HealthView | null, options: StartOptions) => {
      candidate.current = options.candidate ?? '';
      window.history.replaceState(null, '', setupHref(options.purpose, selected.caseId, personaId));
      actions.start(selected, personaId, health, options);
    },
    [actions],
  );

  if (state.phase === 'starting' || state.phase === 'active') {
    return <ConsultationRoom state={state} actions={actions} stageRef={stageRef} />;
  }
  if (state.phase === 'ended' && state.receipt) {
    return (
      <AppShell area="student" active="exam" mode={mode}>
        <ExamSubmittedScreen
          receipt={state.receipt}
          onStartNew={() => {
            actions.leave();
            window.location.hash = '#/';
          }}
        />
      </AppShell>
    );
  }
  // Between "ended" and the redirect above there is one render; keep the shell steady meanwhile.
  if (state.phase === 'ended') return <AppShell area="student" active="progress" mode={mode}>{null}</AppShell>;

  const active: NavKey = route.name === 'setup' ? (route.purpose === 'exam' ? 'exam' : 'practice') : (NAV[route.name] ?? 'overview');

  let screen;
  if (route.name === 'cases') screen = <CaseLibraryScreen />;
  else if (route.name === 'setup') {
    screen = (
      <SessionSetupScreen
        key={`${route.purpose}:${route.caseId ?? ''}:${route.personaId ?? ''}`}
        purpose={route.purpose}
        initialCaseId={route.caseId}
        initialPersonaId={route.personaId}
        initialCandidate={route.purpose === 'exam' ? candidate.current : undefined}
        startError={state.startError}
        onStart={start}
      />
    );
  } else if (route.name === 'progress') screen = <ProgressScreen />;
  else if (route.name === 'review') {
    const record = history.find((item) => item.id === route.recordId);
    const cases = catalog.status === 'ready' ? catalog.cases : [];
    screen = record ? (
      <SummaryScreen
        summary={record.summary}
        recordedAt={record.endedAt}
        again={{ label: 'Practise again', href: setupHref('practice', record.caseId, record.personaId) }}
        alternatives={otherPersonas(cases, record.caseId, record.personaId)}
        notes={record.notes}
        symptoms={record.symptoms}
        transcript={record.transcript}
        patientName={record.patientName.split(' ')[0]}
      />
    ) : source === 'local' ? (
      // The history is still loading from the server; the run may well be there.
      <Skeleton lines={4} label="Loading this consultation…" />
    ) : (
      <EmptyState icon="history" title="This summary is no longer stored" action={<a className="btn btn--primary" href="#/progress">Go to my progress</a>}>
        It may have been cleared, or it belongs to another browser. History is kept per browser on the Sentia server.
      </EmptyState>
    );
  } else screen = <DashboardScreen />;

  return (
    <AppShell area="student" active={active} mode={mode}>
      {screen}
    </AppShell>
  );
}

/** Links to the same case with each other personality, if the case is still available. */
function otherPersonas(cases: readonly CaseSummaryView[], caseId: string, personaId: string): SummaryLink[] {
  const found = cases.find((item) => item.caseId === caseId);
  if (!found) return [];
  return found.personas
    .filter((persona) => persona.id !== personaId)
    .map((persona) => ({ label: `Try “${persona.label}”`, href: setupHref('practice', caseId, persona.id) }));
}
