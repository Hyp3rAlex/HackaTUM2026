import { useEffect, useRef, useState } from 'react';
import type { DocumentedSymptom, StickyNote, SummaryView, TranscriptLine } from '@vip/shared';
import { Icon } from '../../ui';
import { buildFeedbackCsv } from './export/csv';
import { downloadBlob } from './export/download';
import { feedbackFileName, localDay, type FeedbackData } from './export/feedbackData';
import { buildFeedbackPdf } from './export/pdf';

export interface ExportMenuProps {
  summary: SummaryView;
  recordedAt?: string;
  notes: StickyNote[];
  symptoms: DocumentedSymptom[];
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

/** A "Download" button with a small menu: the feedback as a PDF or a CSV, generated in the browser. */
export function ExportMenu({ summary, recordedAt, notes, symptoms, transcript, patientName }: ExportMenuProps) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      root.current?.querySelector<HTMLButtonElement>('[data-testid="export-toggle"]')?.focus();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const save = (extension: 'pdf' | 'csv') => {
    setOpen(false);
    try {
      const data: FeedbackData = { summary, notes, symptoms, transcript, patientName, date: localDay(recordedAt, new Date()) };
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
    <div className="export-drop" ref={root} data-testid="export-menu">
      <button type="button" className="btn" aria-haspopup="menu" aria-expanded={open} data-testid="export-toggle" onClick={() => setOpen((value) => !value)}>
        <DownloadIcon />
        Download
        <Icon name="chevronDown" size={14} />
      </button>
      {open ? (
        <div className="export-drop-menu" role="menu" aria-label="Download your feedback">
          <button type="button" role="menuitem" className="export-drop-item" data-testid="export-pdf" onClick={() => save('pdf')}>
            <strong>PDF</strong>
            <span>To read or print</span>
          </button>
          <button type="button" role="menuitem" className="export-drop-item" data-testid="export-csv" onClick={() => save('csv')}>
            <strong>CSV</strong>
            <span>A table for a spreadsheet</span>
          </button>
          <p className="export-drop-note">Made in your browser. Nothing is uploaded.</p>
        </div>
      ) : null}
      <p className={`export-drop-status${status.kind === 'error' ? ' export-drop-status--error' : ''}`} role="status" data-testid="export-status">
        {status.kind === 'done' ? `Download started: ${status.fileName}` : null}
        {status.kind === 'error' ? 'The file could not be created. Please try again.' : null}
      </p>
    </div>
  );
}
