import { Accordion } from '../../ui';
import { type ChartFrame, coveragePoints, formatDateTime, formatDay } from './format';
import type { PracticeRecord } from './history';

/** Percent units: the line is stretched to the box, dots and labels are placed over it in HTML so text never scales. */
const FRAME: ChartFrame = { width: 100, height: 100, left: 5, right: 5, top: 16, bottom: 4 };
const TICKS = [1, 0.5, 0];
const tickY = (ratio: number) => FRAME.top + (1 - ratio) * (FRAME.height - FRAME.top - FRAME.bottom);

/** History coverage per practice session, oldest on the left, with the same figures as a table. */
export function CoverageChart({ records }: { records: readonly PracticeRecord[] }) {
  const points = coveragePoints(records, FRAME);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  const dense = points.length > 8;
  const description = `History coverage across ${points.length} practice consultations, oldest first: ${points.map((point) => point.label).join(', ')}.`;
  return (
    <>
      <div className="cov-chart" role="img" aria-label={description}>
        <div className="cov-chart-ticks" aria-hidden="true">
          {TICKS.map((ratio) => (
            <span key={ratio} style={{ top: `${tickY(ratio)}%` }}>
              {ratio * 100}%
            </span>
          ))}
        </div>
        <div className="cov-chart-plot" aria-hidden="true">
          <svg viewBox={`0 0 ${FRAME.width} ${FRAME.height}`} preserveAspectRatio="none" focusable="false">
            {TICKS.map((ratio) => (
              <line key={ratio} className="cov-chart-grid" x1="0" x2={FRAME.width} y1={tickY(ratio)} y2={tickY(ratio)} />
            ))}
            <polyline className="cov-chart-line" points={points.map((point) => `${point.x},${point.y}`).join(' ')} />
          </svg>
          {points.map((point) => (
            <span key={point.id} className="cov-chart-dot" style={{ left: `${point.x}%`, top: `${point.y}%` }}>
              {dense && point !== first && point !== last ? null : <span className="cov-chart-value">{point.label}</span>}
            </span>
          ))}
        </div>
        <div className="cov-chart-axis" aria-hidden="true">
          <span>{formatDay(first.endedAt)}</span>
          <span>{points.length} consultations</span>
          <span>{formatDay(last.endedAt)}</span>
        </div>
      </div>
      <Accordion title="Show these figures as a table">
        <div className="table-scroll">
          <table className="table">
            <caption className="visually-hidden">History coverage per practice consultation, oldest first</caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Patient</th>
                <th scope="col" className="num">
                  Key facts found
                </th>
                <th scope="col" className="num">
                  Coverage
                </th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.id}>
                  <td>{formatDateTime(point.endedAt)}</td>
                  <td>{point.patientName}</td>
                  <td className="num">
                    {point.found} of {point.total}
                  </td>
                  <td className="num">{point.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Accordion>
    </>
  );
}
