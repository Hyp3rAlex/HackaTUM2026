import type { InstructorView } from '@vip/shared';
import { useState } from 'react';
import { CATEGORY_LABELS } from '../../app/labels';
import { EXAMS_HREF } from '../../app/useHashRoute';
import { Icon, ModeBadge, SectionHeader, Skeleton, StatusBadge, TabPanel, Tabs } from '../../ui';
import { ConversationTab, type TurnOrder } from './ConversationTab';
import { DiagnosticsTab } from './DiagnosticsTab';
import { FactsTab } from './FactsTab';
import { OverviewTab } from './OverviewTab';
import { deriveEvents } from './events';
import { NO_FILTER, type FactFilter, factCoverage } from './facts';
import { useInstructorPolling } from './useInstructorPolling';

type TabId = 'overview' | 'facts' | 'conversation' | 'diagnostics';
const ID_BASE = 'instructor';

const clock = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Live view of one consultation for the instructor. Polls; nothing here is shown to students. */
export function InstructorScreen({ sessionId }: { sessionId: string }) {
  const { data, error, live, updatedAt } = useInstructorPolling(sessionId);
  // View state lives here so that polling, and switching tabs, never resets it.
  const [tab, setTab] = useState<TabId>('overview');
  const [factFilter, setFactFilter] = useState<FactFilter>(NO_FILTER);
  const [turnOrder, setTurnOrder] = useState<TurnOrder>('newest');

  const offline = Boolean(error) || !live;
  const pollLabel = !live ? 'Paused (tab hidden)' : error ? 'Not updating' : updatedAt ? 'Live, updates every 1.5 s' : 'Loading…';

  return (
    <div className="page page--wide ins" data-testid="instructor-view">
      <SectionHeader
        eyebrow="Instructor workspace · demo, not access controlled"
        title={data ? data.caseTitle : 'Session analysis'}
        description={
          <span className="ins-meta">
            <span>
              Session <code>{sessionId}</code>
            </span>
            {data ? <span>{data.persona.label}</span> : null}
            {data?.exam ? (
              <span>
                Exam candidate <strong>{data.exam.candidate}</strong> · started {clock(data.exam.startedAt)}
              </span>
            ) : null}
          </span>
        }
        actions={
          <>
            {data?.exam ? (
              <StatusBadge tone={data.exam.timedOut ? 'warning' : 'brand'} icon={data.exam.timedOut ? 'clock' : 'exam'}>
                {data.exam.timedOut ? 'Exam · time up' : 'Exam'}
              </StatusBadge>
            ) : null}
            {data?.ended ? (
              <StatusBadge tone="neutral" icon="end">
                Ended
              </StatusBadge>
            ) : null}
            {data ? <ModeBadge mode={data.mode} /> : null}
            <span className={`ins-poll ins-poll--${offline ? 'offline' : 'online'}`} data-testid="instructor-poll-status" role="status">
              <Icon name={offline ? 'alert' : 'activity'} size={14} />
              {pollLabel}
            </span>
          </>
        }
      />

      {error ? (
        <p className="notice notice--error" role="alert" data-testid="instructor-error">
          <span>
            {error}
            {data ? ' Showing the last data received.' : ''}
          </span>
          <a className="link" href={EXAMS_HREF}>
            Exam results
          </a>
        </p>
      ) : null}

      {!data ? (
        error ? null : (
          <section className="card" aria-busy="true">
            <Skeleton lines={4} label="Loading session…" />
          </section>
        )
      ) : (
        <>
          {data.reviewStatus === 'draft' ? (
            <p className="notice notice--info">
              <span className="ins-notice-text">
                <Icon name="info" size={16} />
                Synthetic case — pending medical review
              </span>
            </p>
          ) : null}
          <Workspace data={data} tab={tab} setTab={setTab} factFilter={factFilter} setFactFilter={setFactFilter} turnOrder={turnOrder} setTurnOrder={setTurnOrder} />
        </>
      )}
    </div>
  );
}

interface WorkspaceProps {
  data: InstructorView;
  tab: TabId;
  setTab: (tab: TabId) => void;
  factFilter: FactFilter;
  setFactFilter: (filter: FactFilter) => void;
  turnOrder: TurnOrder;
  setTurnOrder: (order: TurnOrder) => void;
}

function Workspace({ data, tab, setTab, factFilter, setFactFilter, turnOrder, setTurnOrder }: WorkspaceProps) {
  // Cheap, linear passes over a few dozen turns and facts: recomputed on every poll on purpose.
  const events = deriveEvents(data.turns, data.facts, CATEGORY_LABELS);
  const coverage = factCoverage(data.facts);
  const studentTurns = data.turns.filter((turn) => turn.student !== null).length;
  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'facts', label: 'Clinical facts', count: coverage.disclosed },
    { id: 'conversation', label: 'Conversation analysis', count: studentTurns },
    { id: 'diagnostics', label: 'Diagnostics', count: data.flags.length > 0 ? data.flags.length : undefined },
  ] as const;

  return (
    <>
      <Tabs tabs={tabs} active={tab} onChange={setTab} label="Session analysis" idBase={ID_BASE} />
      <TabPanel idBase={ID_BASE} id="overview" active={tab}>
        <OverviewTab data={data} events={events} coverage={coverage} />
      </TabPanel>
      <TabPanel idBase={ID_BASE} id="facts" active={tab}>
        <FactsTab facts={data.facts} trust={data.emotion.state.trust} filter={factFilter} onFilter={setFactFilter} />
      </TabPanel>
      <TabPanel idBase={ID_BASE} id="conversation" active={tab}>
        <ConversationTab data={data} events={events} order={turnOrder} onOrder={setTurnOrder} />
      </TabPanel>
      <TabPanel idBase={ID_BASE} id="diagnostics" active={tab}>
        <DiagnosticsTab data={data} />
      </TabPanel>
    </>
  );
}
