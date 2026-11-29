import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, RefObject } from 'react';
import { ACTIVITY_LABELS, EMOTION_LABELS } from '../../app/labels';
import { instructorHref } from '../../app/useHashRoute';
import { BRAND, BrandMark, Icon, StatusBadge } from '../../ui';
import type { CameraTarget } from '@vip/shared';
import { MAX_NOTES, NotesBoard } from '../notes/NotesBoard';
import { REGIONS, SymptomAtlas, regionAncestry } from '../symptoms';
import type { AnatomicalRegionId } from '../symptoms';
import { CameraControls } from './CameraControls';
import { AVATAR_UNAVAILABLE_NOTICE } from './controller';
import type { ConsultationState, TranscriptEntry } from './controller';
import { formatCountdown, isNearBottom, timeFraction } from './roomLogic';
import type { ConsultationActions } from './useConsultation';

/**
 * Tabs of the workspace on the right. SYMPTOMS TAB PLUG-IN POINT: to add a third workspace (e.g.
 * the Symptom Atlas), add one entry here and one branch in `WorkspacePanel` below; the tab strip,
 * arrow-key navigation and the panel wiring follow from this list.
 */
const WORKSPACE_TABS = [
  { id: 'transcript', label: 'Transcript', icon: 'practice', hint: 'Live transcript' },
  { id: 'notes', label: 'Notes', icon: 'cases', hint: 'Double-click the board to add a note' },
  { id: 'symptoms', label: 'Symptoms', icon: 'target', hint: 'Body map' },
] as const;

/** The atlas names camera views its own way; these are the views the avatar can actually show. */
const ATLAS_CAMERA: Readonly<Record<string, CameraTarget>> = {
  face: 'face', head: 'face', eyes: 'eyes', mouth: 'mouth', neck: 'neck', chest: 'chest', abdomen: 'abdomen',
  leftHand: 'left-hand', rightHand: 'right-hand', bothHands: 'hands',
};

/** The camera view for a region: its own, or the nearest parent's. */
function cameraForRegion(region: AnatomicalRegionId): CameraTarget | null {
  const hint = regionAncestry(region).find((entry) => entry.cameraTarget)?.cameraTarget;
  return hint ? ATLAS_CAMERA[hint] ?? null : null;
}
type WorkspaceTab = (typeof WORKSPACE_TABS)[number]['id'];

interface Props {
  state: ConsultationState;
  actions: ConsultationActions;
  stageRef: RefObject<HTMLDivElement | null>;
}

/**
 * The consultation studio: patient on the left, conversation on the right.
 *
 * The element behind `stageRef` belongs to the avatar provider. It is rendered unconditionally and
 * never re-keyed, so state updates, focus mode and full screen never remount the avatar.
 */
export function ConsultationRoom({ state, actions, stageRef }: Props) {
  const { session, caseSummary } = state;
  const patient = session?.case.patient ?? caseSummary?.patient ?? null;
  const starting = state.phase === 'starting';
  const setting = session?.case.setting ?? caseSummary?.setting ?? 'Consultation';
  const firstName = patient?.name.split(' ')[0] ?? 'Patient';
  const exam = session?.exam ?? null;
  const mic = state.mic;
  const micHint = mic.starting ? 'Starting microphone…' : mic.on ? 'Microphone on — click to mute' : 'Microphone off — click to speak';
  const room = useRef<HTMLElement | null>(null);
  const [panel, setPanel] = useState<WorkspaceTab>('transcript');
  const { fullscreen, toggleFullscreen, fullscreenSupported } = useFullscreen(room);
  const cameraTargets = state.cameraTargets;
  const examinable = useMemo(
    () => REGIONS.filter((region) => { const target = cameraForRegion(region.id); return target !== null && cameraTargets.includes(target); }).map((region) => region.id),
    [cameraTargets],
  );

  return (
    <main ref={room} className="studio" data-testid="consultation-room" data-phase={state.phase} data-exam={exam ? 'true' : 'false'}>
      <header className="studio-bar glass">
        <BrandMark size={28} compact />
        <div className="studio-patient">
          <h1 data-testid="patient-name">{patient ? `${patient.name}, ${patient.age}` : 'Patient'}</h1>
          <p>
            {setting}
            {/* In an exam the patient's manner is part of the assessment, so it is not named. */}
            {session && !exam ? ` · ${session.persona.label}` : ''}
          </p>
        </div>
        <div className="studio-bar-right">
          {exam ? <ExamTimer endsAt={exam.endsAt} durationSec={exam.durationSec} active={state.phase === 'active' && state.busy === null} onTimeUp={actions.end} /> : null}
          <SessionStatus mode={session?.mode ?? null} online={state.connection === 'online'} />
          {session && !exam ? (
            <a className="btn btn--soft btn--pill btn--small" data-testid="open-instructor" href={instructorHref(session.sessionId)} target="_blank" rel="noreferrer">
              <Icon name="instructor" size={16} />
              Instructor view
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          ) : null}
          {fullscreenSupported ? (
            <button
              type="button"
              className="studio-icon-btn"
              data-testid="fullscreen-toggle"
              aria-pressed={fullscreen}
              aria-label="Full screen"
              title={fullscreen ? 'Leave full screen' : 'Full screen'}
              onClick={toggleFullscreen}
            >
              <Icon name={fullscreen ? 'collapse' : 'expand'} size={18} />
            </button>
          ) : null}
        </div>
      </header>

      <div className="studio-grid">
        <section className="studio-stage" aria-label="Patient">
          {/* The room behind the patient zooms with the camera view, so a close-up of the patient is a close-up of the room. */}
          <div className="studio-backdrop" aria-hidden="true" data-camera={state.camera} data-testid="studio-backdrop" />
          {/* The avatar provider owns everything inside this element. React renders nothing into it. */}
          <div ref={stageRef} className="studio-canvas" data-testid="avatar-stage" data-avatar={state.avatarStatus} />
          {state.avatarStatus === 'loading' ? (
            <div className="studio-overlay" role="status">
              <span className="spinner" aria-hidden="true" />
              Preparing the patient…
            </div>
          ) : null}
          {state.avatarStatus !== 'loading' && !state.avatarVisual ? (
            <div className="studio-overlay studio-overlay--placeholder">
              <svg viewBox="0 0 120 120" className="studio-silhouette" aria-hidden="true">
                <circle cx="60" cy="44" r="22" />
                <path d="M18 112c2-26 20-40 42-40s40 14 42 40z" />
              </svg>
              <p data-testid="avatar-fallback-notice" role="status">
                {state.avatarStatus === 'fallback' ? AVATAR_UNAVAILABLE_NOTICE : 'Avatar and audio unavailable — text only'}
              </p>
            </div>
          ) : null}

          <span className={`studio-activity glass studio-activity--${state.activity}`} data-testid="activity-indicator" data-activity={state.activity}>
            <span className="level-icon" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
            <span className="visually-hidden">Patient is </span>
            {ACTIVITY_LABELS[state.activity]}
          </span>

          {/* In an exam the mood is not shown, so it cannot be used as a hint. */}
          <div className={`studio-mood glass${state.emotionOnAvatar ? '' : ' studio-mood--emphasis'}`} hidden={exam !== null}>
            <span className="studio-mood-label" aria-hidden="true">
              Patient seems
            </span>
            <span className={`mood mood--${state.emotion}`} data-testid="emotion-indicator" data-emotion={state.emotion} role="status">
              <span className="mood-dot" aria-hidden="true" />
              <span className="visually-hidden">Patient seems </span>
              {EMOTION_LABELS[state.emotion]}
            </span>
          </div>

          {state.avatarVisual ? (
            <CameraControls
              available={state.cameraTargets}
              selected={state.camera}
              onSelect={actions.setCamera}
              autoFocus={exam ? null : state.autoFocus}
              onAutoFocus={actions.setAutoFocus}
              disabled={state.phase !== 'active'}
            />
          ) : null}

          <div className="studio-dock glass" role="group" aria-label="Consultation controls">
            <button
              type="button"
              className={`dock-mic${mic.on ? ' dock-mic--on' : ''}`}
              data-testid="mic-toggle"
              aria-pressed={mic.on}
              aria-label="Microphone"
              title={mic.reason ?? micHint}
              aria-describedby={mic.reason ? 'mic-reason' : undefined}
              disabled={state.phase !== 'active' || !mic.available || mic.starting}
              onClick={actions.toggleMic}
            >
              <Icon name={mic.on ? 'mic' : 'micOff'} size={22} />
            </button>
            <button type="button" className="dock-btn" data-testid="interrupt" disabled={!state.patientSpeaking} onClick={actions.interrupt}>
              <Icon name="hand" size={18} />
              <span>Interrupt</span>
            </button>
            <label className="dock-btn dock-switch" title="Hear the patient's replies aloud">
              <input
                type="checkbox"
                role="switch"
                checked={state.voiceReplies}
                data-testid="voice-replies-toggle"
                onChange={(event) => actions.setVoiceReplies(event.target.checked)}
              />
              <Icon name={state.voiceReplies ? 'volume' : 'volumeOff'} size={18} />
              <span>Voice</span>
              <span className="dock-switch-track" aria-hidden="true" />
            </label>
            {exam ? null : (
              <button type="button" className="dock-btn" data-testid="reset-session" disabled={starting || state.busy !== null} onClick={actions.reset}>
                <Icon name="reset" size={18} />
                <span>{state.busy === 'reset' ? 'Resetting…' : 'Reset'}</span>
              </button>
            )}
            <button type="button" className="dock-end" data-testid="end-consultation" disabled={starting || state.busy !== null} onClick={actions.end}>
              <Icon name="end" size={18} />
              <span>{state.busy === 'end' ? 'Ending…' : exam ? 'Submit exam' : 'End consultation'}</span>
            </button>
          </div>
        </section>

        <section className="studio-talk" aria-labelledby="talk-heading">
          <div className="studio-talk-header">
            <h2 id="talk-heading" className="visually-hidden">
              {panel === 'transcript' ? 'Conversation' : panel === 'notes' ? 'Your notes' : WORKSPACE_TABS.find((tab) => tab.id === panel)?.label}
            </h2>
            {/* Transcript and sticky notes share the panel (notes board by Max Ernst). */}
            <div className="studio-tabs" role="tablist" aria-label="Transcript, notes or symptoms" onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              const at = WORKSPACE_TABS.findIndex((tab) => tab.id === panel);
              const step = event.key === 'ArrowRight' ? 1 : WORKSPACE_TABS.length - 1;
              const next = WORKSPACE_TABS[(at + step) % WORKSPACE_TABS.length]?.id ?? 'transcript';
              setPanel(next);
              event.currentTarget.querySelector<HTMLButtonElement>(`[data-testid="tab-${next}"]`)?.focus();
            }}>
              {WORKSPACE_TABS.map(({ id, label, icon }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`talk-tab-${id}`}
                  aria-selected={panel === id}
                  aria-controls="talk-panel"
                  tabIndex={panel === id ? 0 : -1}
                  className="studio-tab"
                  data-testid={`tab-${id}`}
                  onClick={() => setPanel(id)}
                >
                  <Icon name={icon} size={16} />
                  {label}
                  {id === 'notes' && state.notes.length > 0 ? <span className="studio-tab-count">{state.notes.length}/{MAX_NOTES}</span> : null}
                </button>
              ))}
            </div>
            <span className="muted">{mic.on ? 'Listening for your voice' : WORKSPACE_TABS.find((tab) => tab.id === panel)?.hint}</span>
          </div>
          <Notices state={state} onDismiss={actions.dismissNotice} />
          <div id="talk-panel" role="tabpanel" aria-labelledby={`talk-tab-${panel}`} className="studio-panel">
            {/* SYMPTOMS TAB PLUG-IN POINT: render the third workspace here, e.g. `panel === 'symptoms' ? <SymptomAtlas /> : ...`. */}
            {panel === 'transcript' ? (
              <Transcript entries={state.transcript} partial={state.partial} starting={starting} patientName={firstName} />
            ) : panel === 'symptoms' ? (
              <SymptomAtlas
                storageKey={session?.sessionId ?? 'no-session'}
                mode={exam ? 'exam' : 'practice'}
                disabled={state.phase !== 'active' || state.turnInFlight}
                onAsk={(question) => {
                  // The question goes through the normal pipeline; the answer is the patient's, per the case.
                  setPanel('transcript');
                  void actions.submit(question);
                }}
                examinableRegions={examinable}
                onExamine={(region) => {
                  // Moves the camera only: no request, no finding.
                  const target = cameraForRegion(region);
                  if (!target || !state.cameraTargets.includes(target)) return false;
                  actions.setCamera(target);
                  return true;
                }}
              />
            ) : (
              <>
                <NotesBoard notes={state.notes} onChange={actions.setNotes} />
                {state.partial ? (
                  <p className="studio-partial" data-testid="transcript-partial" aria-hidden="true">
                    Hearing you: {state.partial}
                  </p>
                ) : null}
              </>
            )}
          </div>
          <Composer state={state} actions={actions} />
          <p className="studio-disclosure" data-testid="ai-disclosure">
            {BRAND.disclosure}
          </p>
        </section>
      </div>
    </main>
  );
}

const SUBMIT_RETRY_MS = 5000;

/** Full screen for the whole studio. The avatar element stays mounted; only the viewport changes. */
function useFullscreen(target: RefObject<HTMLElement | null>) {
  const [fullscreen, setFullscreen] = useState(false);
  const supported = typeof document !== 'undefined' && document.fullscreenEnabled === true;

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      // Leaving the consultation also leaves full screen.
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void target.current?.requestFullscreen().catch(() => undefined);
  }, [target]);

  return { fullscreen, toggleFullscreen, fullscreenSupported: supported };
}

/** Countdown for exams. Submits when the time runs out, and tries again if that submission fails. */
function ExamTimer({ endsAt, durationSec, active, onTimeUp }: { endsAt: string; durationSec: number; active: boolean; onTimeUp: () => void }) {
  const deadline = Date.parse(endsAt);
  const [now, setNow] = useState(() => Date.now());
  const lastAttempt = useRef(0);
  // An unreadable deadline must neither show nonsense nor submit the exam at once.
  const valid = Number.isFinite(deadline);
  const left = valid ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    // `active` is false while a submission is in flight; after a failure it turns true again.
    if (valid && left === 0 && active && now - lastAttempt.current >= SUBMIT_RETRY_MS) {
      lastAttempt.current = now;
      onTimeUp();
    }
  }, [valid, left, active, now, onTimeUp]);

  const low = valid && left <= 60;
  const shown = valid ? formatCountdown(left) : '–:––';
  return (
    <span className={`exam-clock${low ? ' exam-clock--low' : ''}`} data-testid="exam-timer" role="timer" aria-live="off" aria-label={`Exam time: ${shown} left`}>
      <span className="badge badge--exam">EXAM</span>
      <Icon name={low ? 'alert' : 'clock'} size={16} />
      <span className="exam-clock-time">{shown}</span>
      <span className="exam-clock-unit">{low ? 'left · final minute' : 'left'}</span>
      <span className="exam-clock-bar" aria-hidden="true">
        <span style={{ width: `${Math.round(timeFraction(left, durationSec) * 100)}%` }} />
      </span>
      {/* Announced once, instead of every second. */}
      <span className="visually-hidden" role="status">
        {low && left > 0 ? 'One minute left.' : ''}
      </span>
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
            <Icon name="close" size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Reply and audio timings are diagnostics: shown to students only with `?debug=1`. */
const SHOW_TIMINGS = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug');

/** Read-only when used on the feedback screen: pass the stored lines and no partial text. */
export function Transcript({ entries, partial, starting, patientName }: { entries: TranscriptEntry[]; partial: string; starting: boolean; patientName: string }) {
  const scroller = useRef<HTMLDivElement | null>(null);
  // Follow new messages only while the reader is at the bottom; scrolling up to re-read is respected.
  const following = useRef(true);
  const [behind, setBehind] = useState(false);
  const lastText = entries[entries.length - 1]?.text;

  const toLatest = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    following.current = true;
    setBehind(false);
  }, []);

  useEffect(() => {
    if (following.current) toLatest();
    else setBehind(true);
  }, [entries.length, lastText, partial, toLatest]);

  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    following.current = isNearBottom(element.scrollTop, element.clientHeight, element.scrollHeight);
    if (following.current) setBehind(false);
  };

  return (
    <div className="studio-transcript-wrap">
      <div ref={scroller} className="transcript" data-testid="transcript" role="log" aria-live="polite" aria-label="Conversation transcript" tabIndex={0} onScroll={onScroll}>
        {entries.length === 0 ? <p className="muted transcript-empty">{starting ? 'Connecting to the patient…' : 'The conversation will appear here.'}</p> : null}
        {entries.map((entry) => (
          <div
            key={entry.key}
            className={`bubble bubble--${entry.role}${entry.pending ? ' bubble--pending' : ''}${entry.interrupted ? ' bubble--interrupted' : ''}`}
            data-testid={`transcript-entry-${entry.role}`}
            data-pending={entry.pending ? 'true' : 'false'}
            data-interrupted={entry.interrupted ? 'true' : 'false'}
          >
            <span className="bubble-who">{entry.role === 'student' ? 'You' : patientName}</span>
            <p className="bubble-text">
              {entry.text || (
                <span className="typing">
                  <span className="visually-hidden">The patient is about to answer</span>
                  <span aria-hidden="true" />
                  <span aria-hidden="true" />
                  <span aria-hidden="true" />
                </span>
              )}
            </p>
            {entry.interrupted ? (
              <span className="bubble-note">
                <Icon name="hand" size={12} /> Interrupted
              </span>
            ) : entry.role === 'student' && entry.pending ? (
              <span className="bubble-note">Sending…</span>
            ) : null}
            {entry.latency && SHOW_TIMINGS ? (
              <span className="bubble-note" data-testid="transcript-latency" title="Time from your message being sent">
                Reply {(entry.latency.replyMs / 1000).toFixed(1)} s
                {entry.latency.audioMs !== undefined ? ` · audio ${(entry.latency.audioMs / 1000).toFixed(1)} s` : ''}
              </span>
            ) : null}
          </div>
        ))}
        {partial ? (
          <div className="bubble bubble--student bubble--partial" data-testid="transcript-partial" aria-hidden="true">
            <span className="bubble-who">
              <Icon name="mic" size={12} /> Hearing you…
            </span>
            <p className="bubble-text">{partial}</p>
          </div>
        ) : null}
      </div>
      {behind ? (
        <button type="button" className="transcript-latest glass" data-testid="transcript-latest" onClick={toLatest}>
          <Icon name="chevronDown" size={16} /> Latest message
        </button>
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
    // Empty the box at once (the message is already in the transcript); put it back if sending failed.
    setText('');
    const accepted = await actions.submit(sent);
    if (!accepted) setText((current) => current || sent);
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
          placeholder={active ? 'Type what you would say to the patient…' : 'Connecting…'}
          value={text}
          disabled={locked}
          aria-describedby="composer-hint"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button type="submit" className="composer-send" data-testid="send-utterance" aria-label={state.turnInFlight ? 'Sending…' : 'Send'} disabled={!canSend}>
          <Icon name="send" size={18} />
        </button>
      </div>
      <span id="composer-hint" className="composer-hint">
        Enter sends · Shift+Enter adds a line
        {remaining <= 80 ? ` · ${remaining} characters left` : ''}
      </span>
      {mic.reason ? (
        <p id="mic-reason" className="mic-reason" data-testid="mic-reason">
          <Icon name="info" size={14} /> {mic.reason}
        </p>
      ) : null}
    </form>
  );
}

/**
 * One status badge instead of separate mode and connection badges: Live (green), Mock mode (amber)
 * or Offline (red). The tooltip explains what the state means. Mock and live stay labelled as such.
 */
function SessionStatus({ mode, online }: { mode: 'live' | 'mock' | null; online: boolean }) {
  const state = !online ? 'offline' : mode === 'live' ? 'live' : mode === 'mock' ? 'mock' : 'unknown';
  const view = {
    live: { tone: 'success', icon: 'check', label: 'Live', title: 'Connected. Live mode: a language model helps understand questions and word replies; the patient engine still decides every fact.' },
    mock: { tone: 'warning', icon: 'info', label: 'Mock mode', title: 'Connected. Mock mode: deterministic patient engine, no external AI service.' },
    unknown: { tone: 'neutral', icon: 'info', label: 'Connected', title: 'Connected. The server did not report its mode.' },
    offline: { tone: 'danger', icon: 'alert', label: 'Offline', title: 'The simulation server cannot be reached.' },
  } as const;
  const { tone, icon, label, title } = view[state];
  return (
    <StatusBadge tone={tone} icon={icon} title={title} data-testid="mode-badge" data-mode={mode ?? 'unknown'} data-connection={online ? 'online' : 'offline'}>
      {label}
    </StatusBadge>
  );
}
