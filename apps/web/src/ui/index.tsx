import type { Mode } from '@vip/shared';
import { useCallback, useEffect, useId, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { BRAND, BrandMark } from './BrandMark';
import { Icon, type IconName } from './icons';

export { BRAND, BrandMark, BrandSymbol } from './BrandMark';
export { Icon, type IconName } from './icons';

const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');

// ---- app shell --------------------------------------------------------------------------------

export type NavKey = 'overview' | 'cases' | 'practice' | 'exam' | 'progress' | 'exam-results' | 'run-history' | 'compare' | 'session-analysis';

interface NavItem {
  key: NavKey;
  label: string;
  short: string;
  href: string;
  icon: IconName;
}

const STUDENT_NAV: NavItem[] = [
  { key: 'overview', label: 'Overview', short: 'Overview', href: '#/', icon: 'home' },
  { key: 'cases', label: 'Clinical cases', short: 'Cases', href: '#/cases', icon: 'cases' },
  { key: 'practice', label: 'Practice', short: 'Practice', href: '#/practice', icon: 'practice' },
  { key: 'exam', label: 'Exam mode', short: 'Exam', href: '#/exam', icon: 'exam' },
  { key: 'progress', label: 'My progress', short: 'Progress', href: '#/progress', icon: 'progress' },
];

const INSTRUCTOR_NAV: NavItem[] = [
  { key: 'exam-results', label: 'Exam results', short: 'Exams', href: '#/instructor/exams', icon: 'flag' },
  { key: 'run-history', label: 'Run history', short: 'History', href: '#/instructor/history', icon: 'history' },
  { key: 'compare', label: 'Compare personalities', short: 'Compare', href: '#/instructor/compare', icon: 'users' },
];

/** Shown only when a language model helps read questions and word replies. */
export function ModeBadge({ mode }: { mode: Mode | null }) {
  if (mode !== 'live') return null;
  return (
    <span className="badge badge--live" data-testid="mode-badge" data-mode="live" title="Live mode: a language model helps understand questions and word replies. The patient engine still decides every fact.">
      LIVE · AI-assisted
    </span>
  );
}

export function Disclosure() {
  return <p className="disclosure">{BRAND.disclosure}</p>;
}

interface AppShellProps {
  area: 'student' | 'instructor';
  /** Highlighted navigation entry, if the current screen is one of them. */
  active?: NavKey;
  mode?: Mode | null;
  children: ReactNode;
}

/** Sidebar on desktop, top bar plus bottom tab bar on small screens. Content scrolls; chrome is glass. */
export function AppShell({ area, active, mode, children }: AppShellProps) {
  const instructor = area === 'instructor';
  const items = instructor ? INSTRUCTOR_NAV : STUDENT_NAV;
  const link = (item: NavItem, compact: boolean) => (
    <a
      key={item.key}
      href={item.href}
      className={cx('nav-link', active === item.key && 'nav-link--active')}
      aria-current={active === item.key ? 'page' : undefined}
      data-testid={`nav-${item.key}`}
    >
      <Icon name={item.icon} size={compact ? 22 : 18} />
      <span>{compact ? item.short : item.label}</span>
    </a>
  );
  return (
    <div className={cx('app', instructor && 'app--instructor')}>
      {/* Routing lives in the hash, so the link must move focus itself rather than navigate. */}
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to content
      </a>
      <aside className="sidebar glass" aria-label={instructor ? 'Instructor workspace' : 'Student workspace'}>
        <a href={instructor ? '#/instructor/exams' : '#/'} className="sidebar-brand" aria-label={`${BRAND.name} — ${instructor ? 'instructor workspace' : 'overview'}`}>
          <BrandMark size={30} sub={instructor ? 'Instructor' : undefined} />
        </a>
        <nav className="sidebar-nav" aria-label="Main">
          {items.map((item) => link(item, false))}
        </nav>
        <div className="sidebar-foot">
          {instructor ? (
            <a href="#/" className="nav-link" data-testid="nav-student">
              <Icon name="arrowLeft" size={18} />
              <span>Student workspace</span>
            </a>
          ) : (
            <a href="#/instructor/exams" className="nav-link nav-link--quiet" data-testid="nav-instructor">
              <Icon name="instructor" size={18} />
              <span>Instructor workspace</span>
            </a>
          )}
          {mode !== undefined ? <ModeBadge mode={mode} /> : null}
          {/* Placeholders: there are no accounts and no settings yet. */}
          <div className="sidebar-account">
            <button type="button" className="nav-link" data-testid="sidebar-settings">
              <Icon name="settings" size={18} />
              <span>Settings</span>
            </button>
            <button type="button" className="sidebar-profile" data-testid="sidebar-profile">
              <span className="sidebar-avatar" aria-hidden="true">
                {instructor ? 'I' : 'S'}
              </span>
              <span className="sidebar-profile-text">
                <span className="sidebar-profile-name">{instructor ? 'Instructor' : 'Student'}</span>
                <span className="sidebar-profile-role">{instructor ? 'Teaching staff' : 'Medical student'}</span>
              </span>
              <Icon name="chevronRight" size={16} />
            </button>
          </div>
        </div>
      </aside>

      <header className="mobilebar glass">
        <a href={instructor ? '#/instructor/exams' : '#/'} className="sidebar-brand">
          <BrandMark size={28} sub={instructor ? 'Instructor' : undefined} />
        </a>
        <a href={instructor ? '#/' : '#/instructor/exams'} className="btn btn--soft btn--pill btn--small">
          {instructor ? 'Student' : 'Instructor'}
        </a>
      </header>

      <main id="main" className="app-main" tabIndex={-1}>
        {children}
        <Disclosure />
      </main>

      {instructor ? null : (
        <nav className="tabbar glass" aria-label="Main">
          {items.map((item) => link(item, true))}
        </nav>
      )}
    </div>
  );
}

// ---- small building blocks --------------------------------------------------------------------

export function SectionHeader({
  eyebrow,
  title,
  description,
  actions,
  level = 1,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  level?: 1 | 2;
}) {
  const Heading = level === 1 ? 'h1' : 'h2';
  return (
    <header className={cx('section-header', level === 2 && 'section-header--sub')}>
      <div className="section-header-text">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <Heading>{title}</Heading>
        {description ? <p className="section-header-lead">{description}</p> : null}
      </div>
      {actions ? <div className="section-header-actions">{actions}</div> : null}
    </header>
  );
}

/** Translucent material. Reserve for navigation, floating controls and overlays. */
export function GlassPanel({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('glass', className)} {...rest}>
      {children}
    </div>
  );
}

export type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'muted';

/** A status always carries its text; colour and icon only reinforce it. */
export function StatusBadge({ tone = 'neutral', icon, children, ...rest }: { tone?: Tone; icon?: IconName; children: ReactNode } & React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={`status-badge status-badge--${tone}`} {...rest}>
      {icon ? <Icon name={icon} size={14} /> : null}
      {children}
    </span>
  );
}

export function MetricCard({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: IconName }) {
  return (
    <div className="metric">
      <span className="metric-label">
        {icon ? <Icon name={icon} size={16} /> : null}
        {label}
      </span>
      <span className="metric-value">{value}</span>
      {hint ? <span className="metric-hint">{hint}</span> : null}
    </div>
  );
}

export function ProgressBar({ value, max, label, tone = 'brand' }: { value: number; max: number; label: string; tone?: 'brand' | 'success' | 'warning' }) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className={`progress progress--${tone}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-valuetext={`${value} of ${max}`}>
      <div className="progress-fill" style={{ width: `${Math.round(ratio * 100)}%` }} />
    </div>
  );
}

/** Circular progress with the figure in the middle. The text inside is supplied by the caller. */
export function ProgressRing({ value, max, size = 132, label, children }: { value: number; max: number; size?: number; label: string; children?: ReactNode }) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const radius = 52;
  const length = 2 * Math.PI * radius;
  return (
    <div className="ring" style={{ width: size, height: size }} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-valuetext={`${value} of ${max}`}>
      <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
        <circle className="ring-track" cx="60" cy="60" r={radius} />
        <circle className="ring-fill" cx="60" cy="60" r={radius} strokeDasharray={`${length * ratio} ${length}`} transform="rotate(-90 60 60)" />
      </svg>
      <div className="ring-label">{children}</div>
    </div>
  );
}

export function EmptyState({ icon = 'sparkle', title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={22} />
      </span>
      <p className="empty-title">{title}</p>
      {children ? <p className="empty-text">{children}</p> : null}
      {action}
    </div>
  );
}

export function Skeleton({ lines = 3, label = 'Loading…' }: { lines?: number; label?: string }) {
  return (
    <div className="skeleton" role="status" aria-busy="true">
      <span className="visually-hidden">{label}</span>
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className="skeleton-line" style={{ width: `${92 - index * 14}%` }} />
      ))}
    </div>
  );
}

// ---- tabs -------------------------------------------------------------------------------------

export interface TabItem<K extends string> {
  id: K;
  label: string;
  count?: number;
}

/** Tab list following the WAI-ARIA pattern: arrow keys move, Home/End jump. Pair with `TabPanel`. */
export function Tabs<K extends string>({ tabs, active, onChange, label, idBase }: { tabs: readonly TabItem<K>[]; active: K; onChange: (id: K) => void; label: string; idBase: string }) {
  const list = useRef<HTMLDivElement | null>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((tab) => tab.id === active);
    const next =
      event.key === 'ArrowRight' ? (index + 1) % tabs.length
      : event.key === 'ArrowLeft' ? (index - 1 + tabs.length) % tabs.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? tabs.length - 1
      : -1;
    const target = tabs[next];
    if (!target) return;
    event.preventDefault();
    onChange(target.id);
    list.current?.querySelector<HTMLButtonElement>(`#${CSS.escape(`${idBase}-tab-${target.id}`)}`)?.focus();
  };
  return (
    <div ref={list} className="tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${idBase}-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`${idBase}-panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            className={cx('tab', selected && 'tab--active')}
            data-testid={`${idBase}-tab-${tab.id}`}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
            {tab.count !== undefined ? <span className="tab-count">{tab.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ idBase, id, active, children }: { idBase: string; id: string; active: string; children: ReactNode }) {
  if (id !== active) return null;
  return (
    <div role="tabpanel" id={`${idBase}-panel-${id}`} aria-labelledby={`${idBase}-tab-${id}`} className="tab-panel" tabIndex={0}>
      {children}
    </div>
  );
}

// ---- accordion and dialog ---------------------------------------------------------------------

/** Native `<details>`: keyboard and screen-reader behaviour come from the browser. */
export function Accordion({ title, meta, defaultOpen = false, children, ...rest }: { title: ReactNode; meta?: ReactNode; defaultOpen?: boolean; children: ReactNode } & React.DetailsHTMLAttributes<HTMLDetailsElement>) {
  return (
    <details className="accordion" open={defaultOpen} {...rest}>
      <summary className="accordion-summary">
        <Icon name="chevronRight" size={16} className="accordion-chevron" />
        <span className="accordion-title">{title}</span>
        {meta ? <span className="accordion-meta">{meta}</span> : null}
      </summary>
      <div className="accordion-body">{children}</div>
    </details>
  );
}

/** Modal dialog on the native `<dialog>`: focus trap, Escape and backdrop are handled by the browser. */
export function Dialog({ open, title, onClose, children, actions }: { open: boolean; title: string; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  const onCancel = useCallback(
    (event: React.SyntheticEvent) => {
      event.preventDefault();
      onClose();
    },
    [onClose],
  );
  return (
    <dialog ref={ref} className="dialog glass" aria-labelledby={titleId} onCancel={onCancel} onClose={onClose}>
      <h2 id={titleId}>{title}</h2>
      <div className="dialog-body">{children}</div>
      <div className="dialog-actions">{actions}</div>
    </dialog>
  );
}
