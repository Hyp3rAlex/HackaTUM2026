import { useId, useState } from 'react';
import type { PointerEvent } from 'react';
import { formatPercent, linePath, nearestIndex, scaleX, scaleY, spreadLabels } from './chart';
import type { ChartBox } from './chart';

export interface EmotionPoint {
  seq: number;
  trust: number;
  anxiety: number;
  openness: number;
}

const BOX: ChartBox = { width: 560, height: 220, padLeft: 40, padRight: 84, padTop: 14, padBottom: 30 };

const SERIES = [
  { key: 'trust', label: 'Trust', dash: undefined },
  { key: 'anxiety', label: 'Anxiety', dash: '7 4' },
  { key: 'openness', label: 'Openness', dash: '2 4' },
] as const;

const GRID = [0, 0.5, 1];

/** Trust, anxiety and openness over the turns of a consultation. */
export function EmotionChart({ points, title }: { points: readonly EmotionPoint[]; title: string }) {
  const [active, setActive] = useState<number | null>(null);
  const titleId = useId();

  if (points.length === 0) return <p className="muted">No turns recorded yet.</p>;

  const count = points.length;
  const last = points[count - 1];
  const labelYs = spreadLabels(
    SERIES.map((series) => scaleY(last ? last[series.key] : 0, BOX)),
    13,
    BOX.padTop + 4,
    BOX.height - BOX.padBottom,
  );
  const shown = active !== null ? points[Math.min(active, count - 1)] : undefined;
  const tickEvery = Math.max(1, Math.ceil(count / 8));

  const onMove = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * BOX.width;
    setActive(nearestIndex(x, count, BOX));
  };

  return (
    <figure className="chart">
      <ul className="chart-legend" aria-hidden="true">
        {SERIES.map((series) => (
          <li key={series.key}>
            <svg width="26" height="8" viewBox="0 0 26 8">
              <line x1="1" y1="4" x2="25" y2="4" className={`chart-line chart-line--${series.key}`} strokeDasharray={series.dash} />
            </svg>
            {series.label}
          </li>
        ))}
      </ul>
      <svg
        viewBox={`0 0 ${BOX.width} ${BOX.height}`}
        role="img"
        aria-labelledby={titleId}
        className="chart-svg"
        onPointerMove={onMove}
        onPointerLeave={() => setActive(null)}
      >
        <title id={titleId}>{title}</title>
        {GRID.map((value) => (
          <g key={value}>
            <line className="chart-grid" x1={BOX.padLeft} x2={BOX.width - BOX.padRight} y1={scaleY(value, BOX)} y2={scaleY(value, BOX)} />
            <text className="chart-tick" x={BOX.padLeft - 8} y={scaleY(value, BOX) + 4} textAnchor="end">
              {formatPercent(value)}
            </text>
          </g>
        ))}
        {points.map((point, index) =>
          index % tickEvery === 0 || index === count - 1 ? (
            <text key={index} className="chart-tick" x={scaleX(index, count, BOX)} y={BOX.height - 10} textAnchor="middle">
              {point.seq}
            </text>
          ) : null,
        )}
        <text className="chart-tick" x={BOX.width - BOX.padRight + 10} y={BOX.height - 10}>
          turn
        </text>
        {shown && active !== null ? (
          <line className="chart-cursor" x1={scaleX(active, count, BOX)} x2={scaleX(active, count, BOX)} y1={BOX.padTop} y2={BOX.height - BOX.padBottom} />
        ) : null}
        {SERIES.map((series, seriesIndex) => (
          <g key={series.key}>
            <path
              className={`chart-line chart-line--${series.key}`}
              d={linePath(points.map((point) => point[series.key]), BOX)}
              strokeDasharray={series.dash}
            />
            {last ? (
              <circle className={`chart-dot chart-dot--${series.key}`} r="4" cx={scaleX(count - 1, count, BOX)} cy={scaleY(last[series.key], BOX)} />
            ) : null}
            {shown && active !== null ? (
              <circle className={`chart-dot chart-dot--${series.key}`} r="4" cx={scaleX(active, count, BOX)} cy={scaleY(shown[series.key], BOX)} />
            ) : null}
            <text className="chart-label" x={BOX.width - BOX.padRight + 10} y={(labelYs[seriesIndex] ?? 0) + 4}>
              {series.label}
            </text>
          </g>
        ))}
      </svg>
      <p className="chart-readout" aria-hidden="true">
        {shown
          ? `Turn ${shown.seq}: trust ${formatPercent(shown.trust)} · anxiety ${formatPercent(shown.anxiety)} · openness ${formatPercent(shown.openness)}`
          : 'Hover over the chart to read the values for a turn.'}
      </p>
      <details className="chart-table">
        <summary>Show values as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Turn</th>
              {SERIES.map((series) => (
                <th scope="col" key={series.key}>
                  {series.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((point, index) => (
              <tr key={index}>
                <th scope="row">{point.seq}</th>
                {SERIES.map((series) => (
                  <td key={series.key}>{formatPercent(point[series.key])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
