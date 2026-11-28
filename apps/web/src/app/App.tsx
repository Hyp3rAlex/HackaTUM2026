import { ConsultationRoom } from '../features/consultation/ConsultationRoom';
import { useConsultation } from '../features/consultation/useConsultation';
import { InstructorScreen } from '../features/instructor/InstructorScreen';
import { SessionSelect } from '../features/session/SessionSelect';
import { SummaryScreen } from '../features/summary/SummaryScreen';
import { useHashRoute } from './useHashRoute';

export function App() {
  const route = useHashRoute();
  // Keyed so a different session id gets a fresh poller.
  if (route.name === 'instructor') return <InstructorScreen key={route.sessionId} sessionId={route.sessionId} />;
  return <StudentApp />;
}

function StudentApp() {
  const { state, actions, stageRef } = useConsultation();

  if (state.phase === 'ended' && state.summary) {
    return <SummaryScreen summary={state.summary} onStartNew={actions.leave} />;
  }
  if (state.phase === 'idle') {
    return <SessionSelect startError={state.startError} onStart={actions.start} />;
  }
  return <ConsultationRoom state={state} actions={actions} stageRef={stageRef} />;
}
