import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, RefObject } from 'react';
import { ArrowIcon, LevelIcon, MicIcon } from '../../app/icons';
import { ACTIVITY_LABELS, EMOTION_LABELS } from '../../app/labels';
import { instructorHref } from '../../app/useHashRoute';
import { ModeBadge } from '../session/ModeBadge';
import { AVATAR_UNAVAILABLE_NOTICE } from './controller';
import type { ConsultationState, TranscriptEntry } from './controller';
import type { ConsultationActions } from './useConsultation';

interface Props {
  state: ConsultationState;
  actions: ConsultationActions;
  stageRef: RefObject<HTMLDivElement | null>;
}

const DISCLOSURE = 'The patient, voice and face are AI-generated. Educational simulation, not medical advice.';

export function ConsultationRoom({ state, actions, stageRef }: Props) {
  const { session, caseSummary } = state;
  const patient = session?.case.patient ?? caseSummary?.patient ?? null;
  const starting = state.phase === 'starting';
  const reviewStatus = session?.case.reviewStatus ?? caseSummary?.reviewStatus;
  const setting = session?.case.setting ?? caseSummary?.setting ?? 'Consultation';
  const firstName = patient?.name.split(' ')[0] ?? 'Patient';
  const exam = session?.exam ?? null;
  const mic = state.mic;
  const micLabel = mic.starting ? 'Starting microphone…' : mic.on ? 'Microphone on' : 'Microphone off';

  return (
    <main className="room shell" data-testid="consultation-room" data-phase={state.phase}>
      <header className="topbar glass">
        <span className="brand-mark" aria-hidden="true">
          VIP
        </span>
        <div className="topbar-patient">
          <h1 data-testid="patient-name">{patient ? `${patient.name}, ${patient.age}` : 'Patient'}</h1>
          <p className="topbar-sub">
            {setting}
            {session ? ` · ${session.persona.label}` : ''}
          </p>
        </div>
        <div className="topbar-right">
          {exam ? <ExamTimer endsAt={exam.endsAt} active={state.phase === 'active'} onTimeUp={actions.end} /> : null}
          <ModeBadge mode={session?.mode ?? null} />
          <span
            className={`chip-pill status-dot status-dot--${state.connection}`}
            data-testid="connection-indicator"
            data-connection={state.connection}
          >
            {state.connection === 'online' ? 'Connected' : 'Server unreachable'}
          </span>
          {reviewStatus === 'draft' ? <span className="chip-pill">Synthetic case · pending medical review</span> : null}
          {session && !exam ? (
            <a
              className="btn btn--soft btn--pill"
              data-testid="open-instructor"
              href={instructorHref(session.sessionId)}
              target="_blank"
              rel="noreferrer"
            >
              Instructor view
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          ) : null}
        </div>
      </header>

      <div className="room-grid">
        <section className="stage glass" aria-label="Patient">
          {/* The avatar provider owns everything inside this element. React renders nothing into it. */}
          <div ref={stageRef} className="stage-canvas" data-testid="avatar-stage" data-avatar={state.avatarStatus} />
          {state.avatarStatus === 'loading' ? (
            <div className="stage-overlay" role="status">
              <span className="spinner" aria-hidden="true" />
              Preparing the patient…
            </div>
          ) : null}
          {state.avatarStatus !== 'loading' && !state.avatarVisual ? (
            <div className="stage-overlay stage-overlay--placeholder" aria-hidden="true">
              <svg viewBox="0 0 120 120" className="stage-silhouette">
                <circle cx="60" cy="44" r="22" />
                <path d="M18 112c2-26 20-40 42-40s40 14 42 40z" />
              </svg>
            </div>
          ) : null}

          <span
            className={`stage-activity chip-pill chip-pill--float pill--${state.activity}`}
            data-testid="activity-indicator"
            data-activity={state.activity}
            role="status"
          >
            <LevelIcon />
            <span className="visually-hidden">Patient is </span>
            {ACTIVITY_LABELS[state.activity]}
          </span>

          {/* In an exam the mood is not shown, so it cannot be used as a hint. */}
          <div className={`mood-card glass${state.emotionOnAvatar ? '' : ' mood-card--emphasis'}`} hidden={exam !== null}>
            <span className="mood-card-label">Patient mood</span>
            <span
              className={`mood-pill mood-pill--${state.emotion}`}
              data-testid="emotion-indicator"
              data-emotion={state.emotion}
              role="status"
            >
              <span className="visually-hidden">Patient seems </span>
              {EMOTION_LABELS[state.emotion]}
            </span>
          </div>

          <div className="dock glass" role="toolbar" aria-label="Consultation controls">
            <button
              type="button"
              className={`dock-mic${mic.on ? ' dock-mic--on' : ''}`}
              data-testid="mic-toggle"
              aria-pressed={mic.on}
              aria-label={micLabel}
              title={micLabel}
              aria-describedby={mic.reason ? 'mic-reason' : undefined}
              disabled={state.phase !== 'active' || !mic.available || mic.starting}
              onClick={actions.toggleMic}
            >
              <MicIcon />
            </button>
            <button
              type="button"
              className="btn btn--dock"
              data-testid="interrupt"
              disabled={!state.patientSpeaking}
              onClick={actions.interrupt}
            >
              Interrupt
            </button>
            <label className="btn btn--dock dock-switch">
              <input
                type="checkbox"
                role="switch"
                checked={state.voiceReplies}
                data-testid="voice-replies-toggle"
                onChange={(event) => actions.setVoiceReplies(event.target.checked)}
              />
              <span className="dock-switch-track" aria-hidden="true" />
              <span>Voice replies</span>
            </label>
            {exam ? null : (
              <button
                type="button"
                className="btn btn--dock"
                data-testid="reset-session"
                disabled={starting || state.busy !== null}
                onClick={actions.reset}
              >
                {state.busy === 'reset' ? 'Resetting…' : 'Reset'}
              </button>
            )}
            <button
              type="button"
              className="btn btn--dark btn--pill"
              data-testid="end-consultation"
              disabled={starting || state.busy !== null}
              onClick={actions.end}
            >
              {state.busy === 'end' ? 'Ending…' : exam ? 'Submit exam' : 'End consultation'}
            </button>
          </div>
        </section>

        <section className="talk glass" aria-labelledby="talk-heading">
          <div className="talk-header">
            <h2 id="talk-heading">Conversation</h2>
            <span className="muted">Live transcript</span>
          </div>
          {state.avatarStatus === 'fallback' || state.avatarStatus === 'none' ? (
            <p className="notice notice--info" role="status" data-testid="avatar-fallback-notice">
              {state.avatarStatus === 'fallback' ? AVATAR_UNAVAILABLE_NOTICE : 'Avatar and audio unavailable — text only'}
            </p>
          ) : null}
          <Notices state={state} onDismiss={actions.dismissNotice} />
          <Transcript entries={state.transcript} partial={state.partial} starting={starting} patientName={firstName} />
          <Composer state={state} actions={actions} />
        </section>
      </div>

      <footer className="room-footer">
        <p className="disclosure" data-testid="ai-disclosure">
          {DISCLOSURE}
        </p>
      </footer>
    </main>
  );
}

/** Countdown for exams. Submits once when the time runs out. */
function ExamTimer({ endsAt, active, onTimeUp }: { endsAt: string; active: boolean; onTimeUp: () => void }) {
  const deadline = Date.parse(endsAt);
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  const left = Math.max(0, Math.ceil((deadline - now) / 1000));

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (left === 0 && active && !fired.current) {
      fired.current = true;
      onTimeUp();
    }
  }, [left, active, onTimeUp]);

  const label = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  return (
    <span className={`chip-pill exam-timer${left <= 60 ? ' exam-timer--low' : ''}`} data-testid="exam-timer" role="timer" aria-live="off">
      <span className="badge badge--exam">EXAM</span>
      {label} left
    </span>
  );
}

function Notices({ state, onDismiss }: { state: ConsultationState; onDismiss: (id: number) => void }) {
  if (state.notices.length === 0) return null;
  return (
    <ul className="notice-list" data-testid="notices">
      {state.notices.map((notice) => (
        <li key={notice.id} className={`notice notice--${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
          <span>{notice.text}</span>
          <button type="button" className="notice-dismiss" aria-label={`Dismiss: ${notice.text}`} onClick={() => onDismiss(notice.id)}>
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

function Transcript({
  entries,
  partial,
  starting,
  patientName,
}: {
  entries: TranscriptEntry[];
  partial: string;
  starting: boolean;
  patientName: string;
}) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const lastText = entries[entries.length - 1]?.text;

  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [entries.length, lastText, partial]);

  return (
    <div
      ref={scroller}
      className="transcript"
      data-testid="transcript"
      role="log"
      aria-live="polite"
      aria-label="Conversation transcript"
      tabIndex={0}
    >
      {entries.length === 0 ? (
        <p className="muted transcript-empty">{starting ? 'Connecting to the patient…' : 'The conversation will appear here.'}</p>
      ) : null}
      {entries.map((entry) => (
        <div
          key={entry.key}
          className={`bubble bubble--${entry.role}${entry.pending ? ' bubble--pending' : ''}`}
          data-testid={`transcript-entry-${entry.role}`}
          data-pending={entry.pending ? 'true' : 'false'}
          data-interrupted={entry.interrupted ? 'true' : 'false'}
        >
          <span className={`bubble-who${entry.role === 'student' ? ' visually-hidden' : ''}`}>
            {entry.role === 'student' ? 'You' : patientName}
          </span>
          <p className="bubble-text">
            {entry.text || (
              <span className="typing" aria-label="Patient is about to answer">
                <span />
                <span />
                <span />
              </span>
            )}
          </p>
          {entry.interrupted ? <span className="bubble-note">Interrupted</span> : null}
        </div>
      ))}
      {partial ? (
        <div className="bubble bubble--student bubble--partial" data-testid="transcript-partial" aria-hidden="true">
          <span className="bubble-who">You (listening…)</span>
          <p className="bubble-text">{partial}</p>
        </div>
      ) : null}
    </div>
  );
}

function Composer({ state, actions }: { state: ConsultationState; actions: ConsultationActions }) {
  const [text, setText] = useState('');
  const input = useRef<HTMLTextAreaElement | null>(null);
  const maxChars = Math.min(state.session?.limits.maxUtteranceChars ?? 600, 600);
  const active = state.phase === 'active';
  const locked = !active || state.turnInFlight || state.busy !== null;
  const canSend = !locked && text.trim().length > 0;
  const remaining = maxChars - text.length;
  const mic = state.mic;

  // Give the focus back once the reply has arrived, so the next question can be typed at once.
  const wasLocked = useRef(locked);
  useEffect(() => {
    if (wasLocked.current && !locked && document.activeElement === document.body) input.current?.focus();
    wasLocked.current = locked;
  }, [locked]);

  const send = async () => {
    if (!canSend) return;
    const sent = text;
    const accepted = await actions.submit(sent);
    if (accepted) setText((current) => (current === sent ? '' : current));
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void send();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <form className="composer" onSubmit={onSubmit}>
      <label htmlFor="utterance-input" className="composer-label">
        Your question or statement
      </label>
      <div className="composer-row">
        <textarea
          id="utterance-input"
          ref={input}
          className="composer-input"
          data-testid="utterance-input"
          rows={1}
          maxLength={maxChars}
          placeholder={active ? 'Ask about smoking, medication, family…' : 'Connecting…'}
          value={text}
          disabled={locked}
          aria-describedby="composer-hint"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          type="submit"
          className="composer-send"
          data-testid="send-utterance"
          aria-label={state.turnInFlight ? 'Sending…' : 'Send'}
          disabled={!canSend}
        >
          <ArrowIcon />
        </button>
      </div>
      <span id="composer-hint" className="composer-hint">
        Enter sends · Shift+Enter adds a line
        {remaining <= 80 ? ` · ${remaining} characters left` : ''}
      </span>
      {mic.reason ? (
        <p id="mic-reason" className="muted mic-reason" data-testid="mic-reason">
          {mic.reason}
        </p>
      ) : null}
    </form>
  );
}
