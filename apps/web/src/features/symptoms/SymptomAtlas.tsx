import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { EmptyState, Icon } from '../../ui';
import '../../styles/symptoms.css';
import { buildQuestion, getDescriptor, hasClosedQuestion, type DescriptorId } from './descriptors';
import { createObservation, loadObservations, observationsReducer, saveObservations, severityText, type SocratesDetails, type SymptomObservation } from './observations';
import { RING_MIN_HEIGHT, RING_MIN_WIDTH, RadialMenu, type MenuLayout } from './RadialMenu';
import { canExamine, getRegion, isWithin, regionAncestry, type AnatomicalRegionId } from './regions';
import {
  BODY_OUTLINE,
  BODY_VIEWBOX,
  HEAD_OUTLINE,
  HEAD_VIEWBOX,
  NECK_OUTLINE,
  bodyShapes,
  headShapes,
  shapePath,
  sideOnViewerLeft,
  sideOnViewerRight,
  type ClipName,
  type DiagramView,
  type RegionShape,
} from './shapes';

export interface SymptomAtlasProps {
  /** Ask the patient: submit this question through the normal consultation pipeline. Absent = hide the action. */
  onAsk?: (question: string) => void;
  /** Request a 3D examination view for a region. Absent or returns false = not supported for that region. */
  onExamine?: (region: AnatomicalRegionId) => boolean;
  /** Regions for which a 3D camera view exists (controls whether "Examine region" is offered). */
  examinableRegions?: readonly AnatomicalRegionId[];
  /** Persistence key (session id). Observations survive tab switches and reloads via sessionStorage (try/catch). */
  storageKey: string;
  disabled?: boolean;
  mode: 'practice' | 'exam';
}

type AtlasView = 'anterior' | 'posterior' | 'head';

const VIEWS: readonly { id: AtlasView; label: string }[] = [
  { id: 'anterior', label: 'Front' },
  { id: 'posterior', label: 'Back' },
  { id: 'head', label: 'Head & neck' },
];

const BROAD_HEAD: readonly { id: AnatomicalRegionId; label: string }[] = [
  { id: 'head', label: 'Whole head' },
  { id: 'head-right', label: 'Right side' },
  { id: 'head-left', label: 'Left side' },
  { id: 'neck', label: 'Whole neck' },
];

const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');

/** Whether an observation on `observed` should light up the shape of `shown`. */
function covers(observed: AnatomicalRegionId, shown: AnatomicalRegionId): boolean {
  if (observed === shown) return true;
  if (observed === 'head-left' || observed === 'head-right') {
    const region = getRegion(shown);
    return region.parent === 'head' && region.laterality === getRegion(observed).laterality;
  }
  return isWithin(shown, observed);
}

// ---- the drawings -----------------------------------------------------------------------------

/** Quiet anatomical cues. Decorative: they carry no information the regions do not. */
const BODY_MARKS: Record<DiagramView, string> = {
  anterior:
    'M79 91Q89 95.500 97.500 92.500M121 91Q111 95.500 102.500 92.500M71 129Q83 138 96 130.500M129 129Q117 138 104 130.500M100 96V150M99 190.500a1.2 1.2 0 1 0 2 0a1.2 1.2 0 1 0-2 0M74 312Q80 318 86 312M114 312Q120 318 126 312M86 170Q88 190 86 204M114 170Q112 190 114 204',
  posterior:
    'M100 76V228M74 100Q86 106 88.500 128M126 100Q114 106 111.500 128M70 243Q84 251 98.500 243M130 243Q116 251 101.500 243M72 318Q80 322 88 318M112 318Q120 322 128 318M86 168Q90 184 88 198M114 168Q110 184 112 198',
};

const FACE_MARKS =
  'M49 72.500Q60 66.500 71 72M111 72.500Q100 66.500 89 72M51 83Q60 77 69 83Q60 88 51 83ZM91 83Q100 77 109 83Q100 88 91 83ZM77 88Q75 102 73.500 108Q80 113.500 86.500 108M69 129Q80 135 91 129M73 146Q80 149 87 146';
const NAPE_MARKS = 'M80 100V158';
const NECK_MARKS: Record<DiagramView, string> = {
  anterior: 'M62 196Q72 201 78.500 204M98 196Q88 201 81.500 204',
  posterior: 'M80 166V214',
};

interface FigureProps {
  shapes: readonly RegionShape[];
  viewBox: { x: number; y: number; width: number; height: number };
  outlines: readonly { clip: ClipName; d: string }[];
  /** Drawn under the regions (ears). */
  underlay?: ReactNode;
  marks: string;
  title: string;
  className: string;
  rovingKey: string | null;
  selected: AnatomicalRegionId | null;
  isRecorded: (id: AnatomicalRegionId) => boolean;
  labelFor: (shape: RegionShape) => string;
  /** Regions that open something else instead of toggling (the head on the body diagram). */
  isLink?: (id: AnatomicalRegionId) => boolean;
  onActivate: (shape: RegionShape, element: Element) => void;
  onPoint: (id: AnatomicalRegionId | null) => void;
  onRove: (key: string) => void;
}

function Figure({ shapes, viewBox, outlines, underlay, marks, title, className, rovingKey, selected, isRecorded, labelFor, isLink, onActivate, onPoint, onRove }: FigureProps) {
  const clipBase = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  // The keyboard focus ring is redrawn above the neighbours, which would otherwise cover half of it.
  const [focusKey, setFocusKey] = useState<string | null>(null);
  return (
    <svg className={className} viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`} role="group" aria-label={title}>
      <defs>
        {outlines.map((outline) => (
          <clipPath key={outline.clip} id={`${clipBase}-${outline.clip}`}>
            <path d={outline.d} />
          </clipPath>
        ))}
      </defs>
      {underlay}
      {outlines.map((outline) => (
        <g key={outline.clip}>
          <path className="atlas-skin" d={outline.d} />
          {shapes.filter((shape) => shape.clip === outline.clip).map((shape) => {
            const link = isLink?.(shape.regionId) ?? false;
            const pressed = selected === shape.regionId;
            return (
              <path
                key={shape.key}
                d={shapePath(shape)}
                clipPath={`url(#${clipBase}-${shape.clip})`}
                className={cx('atlas-region', isRecorded(shape.regionId) && 'atlas-region--recorded', pressed && 'atlas-region--selected')}
                role="button"
                tabIndex={rovingKey === shape.key ? 0 : -1}
                aria-label={labelFor(shape)}
                aria-pressed={link ? undefined : pressed}
                data-shape-key={shape.key}
                data-region={shape.regionId}
                data-testid={`atlas-region-${shape.regionId}`}
                onClick={(event) => onActivate(shape, event.currentTarget)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  onActivate(shape, event.currentTarget);
                }}
                onFocus={(event) => {
                  onRove(shape.key);
                  onPoint(shape.regionId);
                  setFocusKey(event.currentTarget.matches(':focus-visible') ? shape.key : null);
                }}
                onBlur={() => {
                  onPoint(null);
                  setFocusKey(null);
                }}
                onPointerEnter={() => onPoint(shape.regionId)}
                onPointerLeave={() => onPoint(null)}
              />
            );
          })}
          {shapes
            .filter((shape) => shape.clip === outline.clip && shape.key === focusKey)
            .map((shape) => (
              <path key={shape.key} className="atlas-focus" d={shapePath(shape)} clipPath={`url(#${clipBase}-${shape.clip})`} />
            ))}
          <path className="atlas-outline" d={outline.d} />
        </g>
      ))}
      <path className="atlas-marks" d={marks} />
    </svg>
  );
}

function SideCaption({ view, half }: { view: DiagramView; half: 'left' | 'right' }) {
  const side = half === 'left' ? sideOnViewerLeft(view) : sideOnViewerRight(view);
  return (
    <span className={`atlas-side atlas-side--${half}`} data-testid={`atlas-caption-${half}`} data-side={side}>
      <span className="atlas-side-badge" aria-hidden="true">
        {side === 'left' ? 'L' : 'R'}
      </span>
      Patient’s {side}
    </span>
  );
}

// ---- SOCRATES details -------------------------------------------------------------------------

const TEXT_FIELDS: readonly { key: Exclude<keyof SocratesDetails, 'severity' | 'uncertain' | 'note'>; label: string; hint: string }[] = [
  { key: 'site', label: 'Site', hint: 'Where exactly' },
  { key: 'onset', label: 'Onset', hint: 'When and how it started' },
  { key: 'character', label: 'Character', hint: 'What it feels like' },
  { key: 'radiation', label: 'Radiation', hint: 'Does it spread anywhere' },
  { key: 'associated', label: 'Associated symptoms', hint: 'Anything that comes with it' },
  { key: 'timing', label: 'Timing', hint: 'Duration, pattern, frequency' },
  { key: 'exacerbating', label: 'Exacerbating factors', hint: 'What makes it worse' },
  { key: 'relieving', label: 'Relieving factors', hint: 'What makes it better' },
];

function DetailsForm({ observation, onDetails, onPatientTold }: { observation: SymptomObservation; onDetails: (patch: Partial<SocratesDetails>) => void; onPatientTold: (value: boolean) => void }) {
  const base = useId();
  const { details } = observation;
  return (
    <div className="atlas-form" data-testid="atlas-details-form">
      <p className="atlas-form-lead">SOCRATES details. Everything is optional.</p>
      <div className="atlas-form-grid">
        {TEXT_FIELDS.map((field) => (
          <label key={field.key} className="atlas-field" htmlFor={`${base}-${field.key}`}>
            <span className="atlas-field-label">{field.label}</span>
            <input
              id={`${base}-${field.key}`}
              className="atlas-input"
              type="text"
              value={details[field.key]}
              placeholder={field.hint}
              maxLength={300}
              autoComplete="off"
              onChange={(event) => onDetails({ [field.key]: event.target.value })}
            />
          </label>
        ))}
        <label className="atlas-field" htmlFor={`${base}-severity`}>
          <span className="atlas-field-label">Severity (0–10)</span>
          <select
            id={`${base}-severity`}
            className="atlas-input"
            data-testid="atlas-severity"
            value={details.severity === null ? '' : String(details.severity)}
            onChange={(event) => onDetails({ severity: event.target.value === '' ? null : Number(event.target.value) })}
          >
            <option value="">Not assessed</option>
            {Array.from({ length: 11 }, (_, value) => (
              <option key={value} value={value}>
                {value === 0 ? '0 – none' : value === 10 ? '10 – worst imaginable' : value}
              </option>
            ))}
          </select>
        </label>
        <label className="atlas-field atlas-field--wide" htmlFor={`${base}-note`}>
          <span className="atlas-field-label">Note</span>
          <textarea id={`${base}-note`} className="atlas-input" rows={2} value={details.note} maxLength={1000} onChange={(event) => onDetails({ note: event.target.value })} />
        </label>
      </div>
      <div className="atlas-checks">
        <label className="atlas-check">
          <input type="checkbox" checked={observation.patientTold} data-testid="atlas-patient-told" onChange={(event) => onPatientTold(event.target.checked)} />
          The patient told me this
        </label>
        <label className="atlas-check">
          <input type="checkbox" checked={details.uncertain} onChange={(event) => onDetails({ uncertain: event.target.checked })} />
          I am uncertain about this
        </label>
      </div>
    </div>
  );
}

// ---- the atlas --------------------------------------------------------------------------------

interface MenuState {
  regionId: AnatomicalRegionId;
  x: number;
  y: number;
  /** Scroll offset when the menu opened: it closes once the diagram scrolls away under it. */
  scrollTop: number;
}

interface Selection {
  regionId: AnatomicalRegionId;
  descriptorId: DescriptorId;
}

/**
 * Body diagram for locating and describing symptoms. It has no case knowledge: it only helps the
 * student phrase a question (sent through `onAsk`) or keep a private, unscored observation.
 */
export function SymptomAtlas(props: SymptomAtlasProps) {
  // A new session starts from its own stored observations.
  return <Atlas key={props.storageKey} {...props} />;
}

function Atlas({ onAsk, onExamine, examinableRegions, storageKey, disabled = false, mode }: SymptomAtlasProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLElement | null>(null);
  const listHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const triggerRef = useRef<Element | null>(null);
  const focusAfterRender = useRef<string | null>(null);
  const counter = useRef(0);
  const headingId = useId();

  const [view, setView] = useState<AtlasView>('anterior');
  const [observations, dispatch] = useReducer(observationsReducer, storageKey, loadObservations);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [pointed, setPointed] = useState<AnatomicalRegionId | null>(null);
  const [roving, setRoving] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => saveObservations(storageKey, observations), [storageKey, observations]);

  useLayoutEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const measure = () => setSize((prev) => (prev.width === node.clientWidth && prev.height === node.clientHeight ? prev : { width: node.clientWidth, height: node.clientHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Focus requested by an action whose own control disappears (view switch, document, delete).
  useEffect(() => {
    const selector = focusAfterRender.current;
    if (!selector) return;
    focusAfterRender.current = null;
    rootRef.current?.querySelector<HTMLElement>(selector)?.focus();
  });

  useEffect(() => {
    if (selection) composerRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selection]);

  // A status is a receipt, not a state: it leaves on its own.
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(''), 6000);
    return () => clearTimeout(timer);
  }, [status]);

  const figures = useMemo(
    () => (view === 'head' ? { front: headShapes('anterior'), back: headShapes('posterior') } : { front: bodyShapes(view), back: [] as RegionShape[] }),
    [view],
  );
  const allShapes = useMemo(() => [...figures.front, ...figures.back], [figures]);
  const rovingKey = allShapes.some((shape) => shape.key === roving) ? roving : (allShapes[0]?.key ?? null);

  const layout: MenuLayout = size.width >= RING_MIN_WIDTH && size.height >= RING_MIN_HEIGHT ? 'ring' : 'list';
  const selectedRegion = menu?.regionId ?? selection?.regionId ?? null;
  const isRecorded = useCallback((id: AnatomicalRegionId) => observations.some((entry) => covers(entry.regionId, id) || (id === 'head' && isWithin(entry.regionId, 'head'))), [observations]);

  const changeView = (next: AtlasView) => {
    setMenu(null);
    setView(next);
  };

  const openMenu = (regionId: AnatomicalRegionId, element: Element) => {
    const host = rootRef.current;
    if (!host) return;
    const frame = host.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    triggerRef.current = element;
    setStatus('');
    setMenu({ regionId, x: box.left + box.width / 2 - frame.left, y: box.top + box.height / 2 - frame.top, scrollTop: scrollRef.current?.scrollTop ?? 0 });
  };

  const activateShape = (shape: RegionShape, element: Element) => {
    if (view !== 'head' && shape.regionId === 'head') {
      focusAfterRender.current = '[data-testid="atlas-broad-head"]';
      changeView('head');
      return;
    }
    openMenu(shape.regionId, element);
  };

  const restoreFocus = () => {
    const target = triggerRef.current;
    if (target instanceof HTMLElement || target instanceof SVGElement) target.focus();
  };

  const closeMenu = (restore: boolean) => {
    setMenu(null);
    if (restore) restoreFocus();
  };

  const pickDescriptor = (descriptorId: DescriptorId) => {
    if (!menu) return;
    setSelection({ regionId: menu.regionId, descriptorId });
    setMenu(null);
    restoreFocus();
  };

  const onStageKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const backward = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    if (!forward && !backward) return;
    if (!(event.target instanceof Element) || !event.target.hasAttribute('data-shape-key')) return;
    const index = allShapes.findIndex((shape) => shape.key === (event.target as Element).getAttribute('data-shape-key'));
    const next = allShapes[(index + (forward ? 1 : -1) + allShapes.length) % allShapes.length];
    if (index < 0 || !next) return;
    event.preventDefault();
    stageRef.current?.querySelector<SVGElement>(`[data-shape-key="${next.key}"]`)?.focus();
  };

  const ask = (question: string) => {
    if (!onAsk || disabled) return;
    onAsk(question);
    setStatus('Question sent to the patient.');
  };

  const documentSelection = () => {
    if (!selection) return;
    counter.current += 1;
    const now = Date.now();
    const id = `obs-${now.toString(36)}-${counter.current}`;
    dispatch({ type: 'add', observation: createObservation(id, selection.regionId, selection.descriptorId, now) });
    setSelection(null);
    setStatus(`Documented: ${getRegion(selection.regionId).label}, ${getDescriptor(selection.descriptorId).summary.toLowerCase()}.`);
    focusAfterRender.current = `[data-observation="${id}"]`;
  };

  const remove = (id: string) => {
    dispatch({ type: 'remove', id });
    if (editing === id) setEditing(null);
    setStatus('Observation deleted.');
    listHeadingRef.current?.focus();
  };

  const examine = (regionId: AnatomicalRegionId) => {
    if (!onExamine || disabled) return;
    setStatus(onExamine(regionId) ? `Examination view: ${getRegion(regionId).label}.` : 'No examination view is available for this region.');
  };
  const offersExamine = (regionId: AnatomicalRegionId): boolean => Boolean(onExamine) && canExamine(regionId, examinableRegions);

  const labelFor = (shape: RegionShape): string => {
    const region = getRegion(shape.regionId);
    if (view !== 'head' && shape.regionId === 'head') return 'Head: open the head and neck detail';
    return isRecorded(shape.regionId) ? `${region.label}, documented` : region.label;
  };

  const figureProps = { rovingKey, selected: selectedRegion, isRecorded, labelFor, onActivate: activateShape, onPoint: setPointed, onRove: setRoving };
  const ears = (
    <g className="atlas-ears">
      <ellipse cx="29" cy="93" rx="6.5" ry="14" />
      <ellipse cx="131" cy="93" rx="6.5" ry="14" />
    </g>
  );
  const headOutlines = [
    { clip: 'neck' as const, d: NECK_OUTLINE },
    { clip: 'head' as const, d: HEAD_OUTLINE },
  ];

  const selectedInfo = selection ? { region: getRegion(selection.regionId), descriptor: getDescriptor(selection.descriptorId) } : null;
  const broader = selectedInfo ? regionAncestry(selectedInfo.region.id).slice(1) : [];

  return (
    <div ref={rootRef} className="atlas" data-testid="symptom-atlas" data-mode={mode} data-menu-layout={layout}>
      <div
        ref={scrollRef}
        className="atlas-scroll"
        onScroll={(event) => {
          if (menu && Math.abs(event.currentTarget.scrollTop - menu.scrollTop) > 4) setMenu(null);
        }}
      >
        <div className="atlas-toolbar">
          <div className="atlas-views" role="group" aria-label="Diagram view">
            {VIEWS.map((entry) => (
              <button key={entry.id} type="button" className="atlas-view" aria-pressed={view === entry.id} data-testid={`atlas-view-${entry.id}`} onClick={() => changeView(entry.id)}>
                {entry.label}
              </button>
            ))}
          </div>
        </div>

        <div ref={stageRef} className={cx('atlas-stage', view === 'head' && 'atlas-stage--head')} onKeyDown={onStageKeyDown}>
          {view === 'head' ? (
            <>
              <div className="atlas-broad" role="group" aria-label="Broad regions">
                {BROAD_HEAD.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={cx('atlas-chip', isRecorded(entry.id) && 'atlas-chip--recorded')}
                    aria-label={getRegion(entry.id).label}
                    aria-pressed={selectedRegion === entry.id}
                    data-testid={`atlas-broad-${entry.id}`}
                    onClick={(event) => openMenu(entry.id, event.currentTarget)}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
              <div className="atlas-heads">
                {(['anterior', 'posterior'] as const).map((side) => (
                  <figure key={side} className="atlas-head" data-testid={`atlas-head-${side}`}>
                    <figcaption className="atlas-head-title">{side === 'anterior' ? 'Front' : 'Back'}</figcaption>
                    <Figure
                      {...figureProps}
                      className="atlas-svg atlas-svg--head"
                      title={`Head and neck, ${side === 'anterior' ? 'front' : 'back'} view`}
                      shapes={side === 'anterior' ? figures.front : figures.back}
                      viewBox={HEAD_VIEWBOX}
                      outlines={headOutlines}
                      underlay={ears}
                      marks={`${side === 'anterior' ? FACE_MARKS : NAPE_MARKS}${NECK_MARKS[side]}`}
                    />
                    <div className="atlas-head-sides">
                      <SideCaption view={side} half="left" />
                      <SideCaption view={side} half="right" />
                    </div>
                  </figure>
                ))}
              </div>
            </>
          ) : (
            <div className="atlas-body" data-testid={`atlas-body-${view}`}>
              <div className="atlas-body-col atlas-body-col--left">
                <SideCaption view={view} half="left" />
                <ul className="atlas-legend" aria-label="Legend">
                  <li>
                    <span className="atlas-swatch atlas-swatch--recorded" aria-hidden="true" />
                    Documented
                  </li>
                  <li>
                    <span className="atlas-swatch atlas-swatch--selected" aria-hidden="true" />
                    Selected
                  </li>
                </ul>
              </div>
              <Figure
                {...figureProps}
                className="atlas-svg atlas-svg--body"
                title={`Body, ${view === 'anterior' ? 'front' : 'back'} view`}
                shapes={figures.front}
                viewBox={BODY_VIEWBOX}
                outlines={[{ clip: 'body', d: BODY_OUTLINE }]}
                marks={BODY_MARKS[view]}
                isLink={(id) => id === 'head'}
              />
              <div className="atlas-body-col atlas-body-col--right">
                <SideCaption view={view} half="right" />
<p className="atlas-tip">Select the head for the detailed head and neck view.</p>
              </div>
            </div>
          )}
          <p className="atlas-readout" data-testid="atlas-readout">
            {pointed ? <strong>{getRegion(pointed).label}</strong> : <span>Select a region to describe a symptom. Arrow keys move between regions.</span>}
          </p>
        </div>

        {selectedInfo ? (
          <section ref={composerRef} className="atlas-composer" aria-label="Selected symptom" data-testid="atlas-composer">
            <header className="atlas-composer-head">
              <div className="atlas-composer-title">
                <span className="atlas-composer-region">{selectedInfo.region.label}</span>
                <span className={`atlas-tag atlas-tag--${selectedInfo.descriptor.group}`}>{selectedInfo.descriptor.label}</span>
              </div>
              <button type="button" className="atlas-icon-btn" aria-label="Clear the selection" onClick={() => setSelection(null)}>
                <Icon name="close" size={16} />
              </button>
            </header>
            {broader.length > 0 ? (
              <p className="atlas-broaden">
                Not sure of the exact spot?
                {broader.map((entry) => (
                  <button key={entry.id} type="button" className="atlas-link" onClick={() => setSelection({ regionId: entry.id, descriptorId: selectedInfo.descriptor.id })}>
                    Use “{entry.label}”
                  </button>
                ))}
              </p>
            ) : null}

            {onAsk ? (
              <div className="atlas-block">
                <h3 className="atlas-block-title">Ask the patient</h3>
                <div className="atlas-question">
                  <div className="atlas-question-text">
                    <span className="atlas-question-kind">Open question{mode === 'practice' ? ' · try this first' : ''}</span>
                    <q>{buildQuestion(selectedInfo.region, selectedInfo.descriptor, 'open')}</q>
                  </div>
                  <button type="button" className="btn btn--primary btn--small" disabled={disabled} data-testid="atlas-ask-open" onClick={() => ask(buildQuestion(selectedInfo.region, selectedInfo.descriptor, 'open'))}>
                    <Icon name="send" size={14} />
                    Ask
                  </button>
                </div>
                {hasClosedQuestion(selectedInfo.descriptor) ? (
                  <div className="atlas-question">
                    <div className="atlas-question-text">
                      <span className="atlas-question-kind">Closed question{mode === 'practice' ? ' · leading' : ''}</span>
                      <q>{buildQuestion(selectedInfo.region, selectedInfo.descriptor, 'closed')}</q>
                    </div>
                    <button type="button" className="btn btn--small" disabled={disabled} data-testid="atlas-ask-closed" onClick={() => ask(buildQuestion(selectedInfo.region, selectedInfo.descriptor, 'closed'))}>
                      <Icon name="send" size={14} />
                      Ask
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="atlas-block">
              <h3 className="atlas-block-title">Document</h3>
              <div className="atlas-document">
                <button type="button" className="btn btn--soft btn--small" data-testid="atlas-document" onClick={documentSelection}>
                  <Icon name="check" size={14} />
                  Document observation
                </button>
                {offersExamine(selectedInfo.region.id) ? (
                  <button type="button" className="btn btn--small" disabled={disabled} data-testid="atlas-examine" onClick={() => examine(selectedInfo.region.id)}>
                    <Icon name="eye" size={14} />
                    Examine region
                  </button>
                ) : null}
              </div>
              <p className="atlas-hint">Saved as your own note. It is not confirmed by the patient, does not change the case and is not scored.</p>
            </div>
          </section>
        ) : null}

        <section className="atlas-list" aria-labelledby={headingId}>
          <h3 id={headingId} ref={listHeadingRef} tabIndex={-1} className="atlas-list-title">
            Your observations
            <span className="atlas-count" data-testid="atlas-count">
              {observations.length}
            </span>
          </h3>
          {observations.length === 0 ? (
            <EmptyState icon="cases" title="Nothing documented yet">
              Select a region, choose a descriptor, then ask the patient or document what you found.
            </EmptyState>
          ) : (
            <ul className="atlas-items">
              {observations.map((entry) => {
                const region = getRegion(entry.regionId);
                const descriptor = getDescriptor(entry.descriptorId);
                const open = editing === entry.id;
                return (
                  <li key={entry.id} className="atlas-item" data-testid="atlas-observation" data-observation={entry.id} tabIndex={-1}>
                    <div className="atlas-item-main">
                      <div className="atlas-item-text">
                        <span className="atlas-item-region">{entry.details.site.trim() || region.label}</span>
                        <span className="atlas-item-summary">{descriptor.summary}</span>
                        <span className="atlas-item-tags">
                          <span className="atlas-tag">Entered by you</span>
                          {entry.patientTold ? <span className="atlas-tag atlas-tag--pain">Patient told me</span> : null}
                          {entry.details.uncertain ? <span className="atlas-tag atlas-tag--warn">Uncertain</span> : null}
                          <span className="atlas-tag" data-testid="atlas-item-severity">
                            Severity {severityText(entry.details.severity)}
                          </span>
                        </span>
                      </div>
                      <div className="atlas-item-actions">
                        <button type="button" className="btn btn--small" aria-expanded={open} data-testid="atlas-edit" onClick={() => setEditing(open ? null : entry.id)}>
                          {open ? 'Done' : 'Edit'}
                        </button>
                        <button type="button" className="atlas-icon-btn atlas-icon-btn--danger" aria-label={`Delete observation: ${region.label}, ${descriptor.summary}`} data-testid="atlas-delete" onClick={() => remove(entry.id)}>
                          <Icon name="trash" size={16} />
                        </button>
                      </div>
                    </div>
                    {offersExamine(entry.regionId) ? (
                      <button type="button" className="atlas-link atlas-link--examine" disabled={disabled} data-testid="atlas-item-examine" onClick={() => examine(entry.regionId)}>
                        <Icon name="eye" size={14} />
                        Examine region
                      </button>
                    ) : null}
                    {open ? (
                      <DetailsForm
                        observation={entry}
                        onDetails={(details) => dispatch({ type: 'update', id: entry.id, patch: {}, details })}
                        onPatientTold={(patientTold) => dispatch({ type: 'update', id: entry.id, patch: { patientTold } })}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <p className="atlas-status" role="status" data-testid="atlas-status">
        {status}
      </p>
      <p className="atlas-foot">Educational diagram, not a validated anatomical atlas.</p>

      {menu ? (
        <RadialMenu
          key={`${menu.regionId}-${layout}`}
          regionLabel={getRegion(menu.regionId).label}
          layout={layout}
          anchor={menu}
          bounds={size}
          selected={selection && selection.regionId === menu.regionId ? selection.descriptorId : null}
          onPick={pickDescriptor}
          onClose={closeMenu}
        />
      ) : null}
    </div>
  );
}
