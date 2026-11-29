import { useId, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { formatPercent, linePath, nearestIndex, scaleX, scaleY, spreadLabels } from './chart';
import type { ChartBox } from './chart';

export interface EmotionPoint {
  seq: number;
  trust: number;
  anxiety: number;
  openness: number;
}

/** An annotated turn. The label is shown on hover and focus; the shape differs per tone. */
export interface ChartMarker {
  seq: number;
  label: string;
  tone: 'positive' | 'negative' | 'neutral';
}

const BOXES: Record<'compact' | 'wide', ChartBox> = {
  compact: { width: 560, height: 220, padLeft: 40, padRight: 84, padTop: 14, padBottom: 30 },
  wide: { width: 760, height: 270, padLeft: 40, padRight: 84, padTop: 30, padBottom: 30 },
};

const SERIES = [
  { key: 'trust', label: 'Trust', dash: undefined },
  { key: 'anxiety', label: 'Anxiety', dash: '7 4' },
  { key: 'openness', label: 'Openness', dash: '2 4' },
] as const;

const GRID = [0, 0.5, 1];

const MARKER_GLYPH: Record<ChartMarker['tone'], string> = { positive: '▲', negative: '▼', neutral: '◆' };
const MARKER_WORD: Record<ChartMarker['tone'], string> = { positive: 'Positive moment', negative: 'Negative moment', neutral: 'Notable moment' };

interface Props {
  points: readonly EmotionPoint[];
  title: string;
  /** Turns to annotate. Markers for turns that are not in `points` are ignored. */
  markers?: readonly ChartMarker[];
  /** `wide` uses a larger drawing area for a full-width placement. */
  variant?: 'compact' | 'wide';
}

/** Trust, anxiety and openness over the turns of a consultation. */
export function EmotionChart({ points, title, markers = [], variant = 'compact' }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const [openMarker, setOpenMarker] = useState<number | null>(null);
  const titleId = useId();
  const box = BOXES[variant];

  if (points.length === 0) return <p className="muted">No turns recorded yet.</p>;

  const count = points.length;
  const last = points[count - 1];
  const labelYs = spreadLabels(
    SERIES.map((series) => scaleY(last ? last[series.key] : 0, box)),
    13,
    box.padTop + 4,
    box.height - box.padBottom,
  );
  const shown = active !== null ? points[Math.min(active, count - 1)] : undefined;
  const tickEvery = Math.max(1, Math.ceil(count / (variant === 'wide' ? 14 : 8)));
  const placed = markers
    .map((marker) => ({ marker, index: points.findIndex((point) => point.seq === marker.seq) }))
    .filter((item) => item.index >= 0);
  const shownMarker = openMarker !== null ? placed.find((item) => item.marker.seq === openMarker) : undefined;

  const onMove = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * box.width;
    setActive(nearestIndex(x, count, box));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const current = active ?? count - 1;
    const next =
      event.key === 'ArrowRight' ? Math.min(count - 1, active === null ? current : current + 1)
      : event.key === 'ArrowLeft' ? Math.max(0, current - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? count - 1
      : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
  };

  const readout = shownMarker
    ? shownMarker.marker.label
    : shown
      ? `Turn ${shown.seq}: trust ${formatPercent(shown.trust)} · anxiety ${formatPercent(shown.anxiety)} · openness ${formatPercent(shown.openness)}`
      : placed.length > 0
        ? 'Hover or use the arrow keys to read a turn. Marked turns explain what happened.'
        : 'Hover or use the arrow keys to read the values for a turn.';

  return (
    <figure className={`chart chart--${variant}`}>
      <ul className="chart-legend" aria-hidden="true">
        {SERIES.map((series) => (
          <li key={series.key}>
            <svg width="26" height="8" viewBox="0 0 26 8">
              <line x1="1" y1="4" x2="25" y2="4" className={`chart-line chart-line--${series.key}`} strokeDasharray={series.dash} />
            </svg>
            {series.label}
          </li>
        ))}
        {placed.length > 0 ? (
          <li className="chart-legend-markers">
            <span className="chart-glyph chart-glyph--positive">▲</span> gain
            <span className="chart-glyph chart-glyph--negative">▼</span> loss
            <span className="chart-glyph chart-glyph--neutral">◆</span> withheld
          </li>
        ) : null}
      </ul>
      <div className="chart-scroll">
      <div
        className="chart-plot"
        tabIndex={0}
        role="group"
        aria-label={`${title}. Use the left and right arrow keys to read each turn.`}
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setActive(null);
        }}
      >
        <svg
          viewBox={`0 0 ${box.width} ${box.height}`}
          role="img"
          aria-labelledby={titleId}
          className="chart-svg"
          onPointerMove={onMove}
          onPointerLeave={() => setActive(null)}
        >
          <title id={titleId}>{title}</title>
          {GRID.map((value) => (
            <g key={value}>
              <line className="chart-grid" x1={box.padLeft} x2={box.width - box.padRight} y1={scaleY(value, box)} y2={scaleY(value, box)} />
              <text className="chart-tick" x={box.padLeft - 8} y={scaleY(value, box) + 4} textAnchor="end">
                {formatPercent(value)}
              </text>
            </g>
          ))}
          {points.map((point, index) =>
            index % tickEvery === 0 || index === count - 1 ? (
              <text key={index} className="chart-tick" x={scaleX(index, count, box)} y={box.height - 10} textAnchor="middle">
                {point.seq}
              </text>
            ) : null,
          )}
          <text className="chart-tick" x={box.width - box.padRight + 10} y={box.height - 10}>
            turn
          </text>
          {placed.map(({ marker, index }) => (
            <line
              key={marker.seq}
              className={`chart-marker-line chart-marker-line--${marker.tone}`}
              x1={scaleX(index, count, box)}
              x2={scaleX(index, count, box)}
              y1={box.padTop - 6}
              y2={box.height - box.padBottom}
            />
          ))}
          {shown && active !== null ? (
            <line className="chart-cursor" x1={scaleX(active, count, box)} x2={scaleX(active, count, box)} y1={box.padTop} y2={box.height - box.padBottom} />
          ) : null}
          {SERIES.map((series, seriesIndex) => (
            <g key={series.key}>
              <path
                className={`chart-line chart-line--${series.key}`}
                d={linePath(points.map((point) => point[series.key]), box)}
                strokeDasharray={series.dash}
              />
              {last ? (
                <circle className={`chart-dot chart-dot--${series.key}`} r="4" cx={scaleX(count - 1, count, box)} cy={scaleY(last[series.key], box)} />
              ) : null}
              {shown && active !== null ? (
                <circle className={`chart-dot chart-dot--${series.key}`} r="4" cx={scaleX(active, count, box)} cy={scaleY(shown[series.key], box)} />
              ) : null}
              <text className="chart-label" x={box.width - box.padRight + 10} y={(labelYs[seriesIndex] ?? 0) + 4}>
                {series.label}
              </text>
            </g>
          ))}
        </svg>
        {placed.map(({ marker, index }) => {
          const left = (scaleX(index, count, box) / box.width) * 100;
          const show = () => {
            setOpenMarker(marker.seq);
            setActive(index);
          };
          const hide = () => setOpenMarker((current) => (current === marker.seq ? null : current));
          return (
            <button
              key={marker.seq}
              type="button"
              className={`chart-marker chart-marker--${marker.tone}`}
              style={{ left: `${left}%`, top: `${(Math.max(0, box.padTop - 28) / box.height) * 100}%` }}
              aria-label={`${MARKER_WORD[marker.tone]}. ${marker.label}`}
              onMouseEnter={show}
              onMouseLeave={hide}
              onFocus={show}
              onBlur={hide}
            >
              <span aria-hidden="true">{MARKER_GLYPH[marker.tone]}</span>
              {openMarker === marker.seq ? (
                <span className={`chart-tip${left > 60 ? ' chart-tip--left' : left < 25 ? ' chart-tip--right' : ''}`} role="tooltip">
                  {marker.label}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      </div>
      <p className="chart-readout" aria-live="polite">
        {readout}
      </p>
      <details className="chart-table">
        <summary>Show values as a table</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Turn</th>
                {SERIES.map((series) => (
                  <th scope="col" key={series.key}>
                    {series.label}
                  </th>
                ))}
                {placed.length > 0 ? <th scope="col" className="chart-table-note">What happened</th> : null}
              </tr>
            </thead>
            <tbody>
              {points.map((point, index) => (
                <tr key={index}>
                  <th scope="row">{point.seq}</th>
                  {SERIES.map((series) => (
                    <td key={series.key}>{formatPercent(point[series.key])}</td>
                  ))}
                  {placed.length > 0 ? <td className="chart-table-note">{placed.find((item) => item.index === index)?.marker.label ?? ''}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
