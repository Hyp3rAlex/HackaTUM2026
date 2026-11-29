import { useState } from 'react';
import type { StickyNote, SummaryView, TranscriptLine } from '@vip/shared';
import { buildFeedbackCsv } from './export/csv';
import { downloadBlob } from './export/download';
import { feedbackFileName, localDay, type FeedbackData } from './export/feedbackData';
import { buildFeedbackPdf } from './export/pdf';

export interface ExportMenuProps {
  summary: SummaryView;
  recordedAt?: string;
  notes: StickyNote[];
  transcript: TranscriptLine[];
  patientName: string;
}

/** Arrow into a tray, in the stroke style of the shared icon set. */
function DownloadIcon() {
  return (
    <svg className="ui-icon" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
    </svg>
  );
}

type Status = { kind: 'idle' } | { kind: 'done'; fileName: string } | { kind: 'error' };

/** Download the feedback as a PDF or a CSV. Both files are generated in the browser. */
export function ExportMenu({ summary, recordedAt, notes, transcript, patientName }: ExportMenuProps) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const save = (extension: 'pdf' | 'csv') => {
    try {
      const data: FeedbackData = { summary, notes, transcript, patientName, date: localDay(recordedAt, new Date()) };
      const fileName = feedbackFileName(data, extension);
      const blob =
        extension === 'pdf'
          ? new Blob([buildFeedbackPdf(data) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
          : new Blob([buildFeedbackCsv(data)], { type: 'text/csv;charset=utf-8' });
      downloadBlob(blob, fileName);
      setStatus({ kind: 'done', fileName });
    } catch {
      setStatus({ kind: 'error' });
    }
  };

  return (
    <section className="export-menu" aria-labelledby="export-menu-title" data-testid="export-menu">
      <div className="export-menu-text">
        <h2 id="export-menu-title">Download your feedback</h2>
        <p>
          Coverage, coaching tips, communication, the emotion timeline, your notes and the transcript — as a PDF to read or a CSV
          table for a spreadsheet. The file is generated in your browser; nothing is uploaded.
        </p>
      </div>
      <div className="export-menu-actions">
        <button type="button" className="btn btn--primary" data-testid="export-pdf" onClick={() => save('pdf')}>
          <DownloadIcon />
          Download PDF
        </button>
        <button type="button" className="btn btn--soft" data-testid="export-csv" onClick={() => save('csv')}>
          <DownloadIcon />
          Download CSV
        </button>
      </div>
      <p className={`export-menu-status${status.kind === 'error' ? ' export-menu-status--error' : ''}`} role="status" data-testid="export-status">
        {status.kind === 'done' ? `Download started: ${status.fileName}` : null}
        {status.kind === 'error' ? 'The file could not be created. Please try again.' : null}
      </p>
    </section>
  );
}
