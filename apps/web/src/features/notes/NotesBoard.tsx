import { useLayoutEffect, useRef } from 'react';
import type { CSSProperties, MouseEvent, PointerEvent } from 'react';
import type { NoteColor, StickyNote } from '../consultation/controller';

const COLORS: NoteColor[] = ['yellow', 'pink', 'blue', 'green', 'orange'];
/** Upper bounds for a new note's top-left corner, in percent. */
const MAX_X = 82;
const MAX_Y = 80;
/** Smallest size a note can be resized to, in CSS pixels. */
const MIN_W = 110;
const MIN_H = 80;
/** Upper limit of notes per board. */
export const MAX_NOTES = 50;

type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const EDGES: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

/** True when the note's title and text are fully visible without scrolling. */
function contentFits(sticky: HTMLElement): boolean {
  const text = sticky.querySelector<HTMLElement>('.sticky-text');
  const title = sticky.querySelector<HTMLElement>('.sticky-title');
  const textFits = !text || text.scrollHeight <= text.clientHeight + 1;
  const titleFits = !title || title.scrollWidth <= title.clientWidth + 1;
  return textFits && titleFits;
}

interface Props {
  notes: StickyNote[];
  onChange?: (notes: StickyNote[]) => void;
  readOnly?: boolean;
}

interface Resize {
  id: string;
  edge: Edge;
  startX: number;
  startY: number;
  left: number;
  top: number;
  width: number;
  height: number;
  boardW: number;
  boardH: number;
}

/**
 * A free-form board of sticky notes. Double-click empty space to add one, drag a note by its top
 * strip, resize it from any edge or corner.
 */
export function NotesBoard({ notes, onChange, readOnly = false }: Props) {
  const board = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const resize = useRef<Resize | null>(null);
  const editable = !readOnly && !!onChange;

  const update = (id: string, change: Partial<StickyNote>) =>
    onChange?.(notes.map((note) => (note.id === id ? { ...note, ...change } : note)));

  const toFront = (note: StickyNote) => {
    if (notes[notes.length - 1]?.id !== note.id) onChange?.([...notes.filter((other) => other.id !== note.id), note]);
  };

  const full = notes.length >= MAX_NOTES;

  const add = (x: number, y: number) => {
    if (full) return;
    const used = new Set(notes.map((note) => note.color));
    const color = COLORS.find((candidate) => !used.has(candidate)) ?? COLORS[notes.length % COLORS.length] ?? 'yellow';
    onChange?.([...notes, { id: crypto.randomUUID(), title: '', text: '', color, x: clamp(x, MAX_X), y: clamp(y, MAX_Y) }]);
  };

  const percentAt = (clientX: number, clientY: number) => {
    const rect = board.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return { x: ((clientX - rect.left) / rect.width) * 100, y: ((clientY - rect.top) / rect.height) * 100 };
  };

  const onBoardDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!editable || event.target !== board.current) return;
    const at = percentAt(event.clientX, event.clientY);
    add(at.x - 4, at.y - 4);
  };

  const onAddClick = () => {
    const step = notes.length % 5;
    add(4 + step * 14, 4 + step * 12);
  };

  // ---- move ----

  const startDrag = (event: PointerEvent<HTMLDivElement>, note: StickyNote) => {
    if (!editable || (event.target as HTMLElement).closest('button')) return;
    const at = percentAt(event.clientX, event.clientY);
    drag.current = { id: note.id, dx: at.x - note.x, dy: at.y - note.y };
    event.currentTarget.setPointerCapture(event.pointerId);
    toFront(note);
  };

  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) return;
    const at = percentAt(event.clientX, event.clientY);
    // Keep the whole note on the board at its current size.
    const sticky = event.currentTarget.parentElement;
    const rect = board.current?.getBoundingClientRect();
    const maxX = sticky && rect?.width ? 100 - (sticky.offsetWidth / rect.width) * 100 : MAX_X;
    const maxY = sticky && rect?.height ? 100 - (sticky.offsetHeight / rect.height) * 100 : MAX_Y;
    update(current.id, { x: clamp(at.x - current.dx, maxX), y: clamp(at.y - current.dy, maxY) });
  };

  const endDrag = () => {
    drag.current = null;
  };

  // ---- resize ----

  const startResize = (event: PointerEvent<HTMLSpanElement>, note: StickyNote, edge: Edge) => {
    const sticky = event.currentTarget.parentElement;
    const area = board.current;
    if (!editable || !sticky || !area) return;
    event.preventDefault();
    event.stopPropagation();
    resize.current = {
      id: note.id,
      edge,
      startX: event.clientX,
      startY: event.clientY,
      left: sticky.offsetLeft,
      top: sticky.offsetTop,
      width: sticky.offsetWidth,
      height: sticky.offsetHeight,
      boardW: area.clientWidth,
      boardH: area.clientHeight,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    toFront(note);
  };

  const moveResize = (event: PointerEvent<HTMLSpanElement>) => {
    const r = resize.current;
    if (!r || r.boardW === 0 || r.boardH === 0) return;
    const dx = event.clientX - r.startX;
    const dy = event.clientY - r.startY;
    let { left, top, width, height } = r;
    const right = r.left + r.width;
    const bottom = r.top + r.height;

    if (r.edge.includes('e')) width = Math.min(Math.max(MIN_W, r.width + dx), r.boardW - r.left);
    if (r.edge.includes('s')) height = Math.min(Math.max(MIN_H, r.height + dy), r.boardH - r.top);
    if (r.edge.includes('w')) {
      left = Math.min(Math.max(0, r.left + dx), right - MIN_W);
      width = right - left;
    }
    if (r.edge.includes('n')) {
      top = Math.min(Math.max(0, r.top + dy), bottom - MIN_H);
      height = bottom - top;
    }
    // Never shrink a note below what its text needs: try the size on the element and keep the last
    // size that still fits instead of squeezing the text into a scrolling box.
    const sticky = event.currentTarget.parentElement;
    if (sticky && (width < sticky.offsetWidth || height < sticky.offsetHeight)) {
      const from = { left: sticky.offsetLeft, top: sticky.offsetTop, width: sticky.offsetWidth, height: sticky.offsetHeight };
      const before = [sticky.style.getPropertyValue('--note-w'), sticky.style.getPropertyValue('--note-h')] as const;
      const fitsAt = (w: number, h: number) => {
        sticky.style.setProperty('--note-w', `min(${Math.round(w)}px, 100%)`);
        sticky.style.setProperty('--note-h', `min(${Math.round(h)}px, 100%)`);
        return contentFits(sticky);
      };
      // Go as far towards the requested size as the text allows.
      let lo = 0;
      let hi = 1;
      if (!fitsAt(width, height)) {
        for (let step = 0; step < 10; step += 1) {
          const mid = (lo + hi) / 2;
          if (fitsAt(from.width + (width - from.width) * mid, from.height + (height - from.height) * mid)) lo = mid;
          else hi = mid;
        }
        const t = lo;
        width = from.width + (width - from.width) * t;
        height = from.height + (height - from.height) * t;
        left = from.left + (left - from.left) * t;
        top = from.top + (top - from.top) * t;
      }
      sticky.style.setProperty('--note-w', before[0]);
      sticky.style.setProperty('--note-h', before[1]);
    }
    update(r.id, {
      x: (left / r.boardW) * 100,
      y: (top / r.boardH) * 100,
      w: Math.round(width),
      h: Math.round(height),
    });
  };

  // Grow a note downwards while typing, so its text never needs a scrollbar.
  useLayoutEffect(() => {
    const area = board.current;
    if (!editable || !area) return;
    for (const sticky of area.querySelectorAll<HTMLElement>('.sticky')) {
      const text = sticky.querySelector<HTMLTextAreaElement>('textarea.sticky-text');
      const id = sticky.dataset.noteId;
      if (!text || !id) continue;
      const missing = text.scrollHeight - text.clientHeight;
      if (missing <= 1) continue;
      const height = Math.min(sticky.offsetHeight + missing, area.clientHeight);
      if (height <= sticky.offsetHeight) continue;
      const note = notes.find((candidate) => candidate.id === id);
      if (note) update(id, { w: note.w ?? sticky.offsetWidth, h: Math.round(height), y: Math.min(note.y, ((area.clientHeight - height) / area.clientHeight) * 100) });
      return; // one note per pass; the effect runs again after the update
    }
  });

  const endResize = () => {
    resize.current = null;
  };

  const visible = readOnly ? notes.filter((note) => note.text.trim() || note.title?.trim()) : notes;

  return (
    <div className="notes">
      {editable ? (
        <div className="notes-toolbar">
          <span className="muted" data-testid="notes-hint">
            {full
              ? `Maximum of ${MAX_NOTES} notes reached · delete one to add another`
              : 'Double-click the board to add a note · drag by the top strip · resize from the edges'}
          </span>
          <button
            type="button"
            className="btn btn--soft btn--pill"
            data-testid="add-note"
            disabled={full}
            title={full ? `Maximum of ${MAX_NOTES} notes` : undefined}
            onClick={onAddClick}
          >
            + Note
          </button>
        </div>
      ) : null}
      <div
        ref={board}
        className={`notes-board${readOnly ? ' notes-board--readonly' : ''}${full ? ' notes-board--full' : ''}`}
        data-testid="notes-board"
        onDoubleClick={onBoardDoubleClick}
      >
        {visible.length === 0 ? (
          <p className="notes-empty muted">{editable ? 'Your notes will appear here.' : 'No notes were taken.'}</p>
        ) : null}
        {visible.map((note) => {
          const style = {
            // A note never grows past the board; positions are clamped so it stays fully visible.
            '--note-w': note.w ? `min(${note.w}px, 100%)` : undefined,
            '--note-h': note.h ? `min(${note.h}px, 100%)` : undefined,
            left: `clamp(0px, ${note.x}%, 100% - var(--note-w))`,
            top: `clamp(0px, ${note.y}%, 100% - var(--note-h))`,
          } as CSSProperties;
          return (
            <div
              key={note.id}
              className={`sticky sticky--${note.color}`}
              data-testid="sticky-note"
              data-note-id={note.id}
              style={style}
            >
              <div
                className="sticky-grip"
                onPointerDown={(event) => startDrag(event, note)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                {editable ? (
                  <>
                    <span className="sticky-colors">
                      {COLORS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          className={`sticky-swatch sticky--${color}${color === note.color ? ' sticky-swatch--on' : ''}`}
                          aria-label={`Colour ${color}`}
                          aria-pressed={color === note.color}
                          onClick={() => update(note.id, { color })}
                        />
                      ))}
                    </span>
                    <button
                      type="button"
                      className="sticky-delete"
                      aria-label="Delete note"
                      onClick={() => onChange?.(notes.filter((other) => other.id !== note.id))}
                    >
                      ×
                    </button>
                  </>
                ) : null}
              </div>
              {editable ? (
                <>
                  <input
                    className="sticky-title"
                    aria-label="Note title (optional)"
                    placeholder="Title"
                    value={note.title ?? ''}
                    onChange={(event) => update(note.id, { title: event.target.value })}
                  />
                  <textarea
                    className="sticky-text"
                    aria-label="Note"
                    placeholder="Write…"
                    value={note.text}
                    autoFocus={note.text === '' && !note.title}
                    onChange={(event) => update(note.id, { text: event.target.value })}
                  />
                  {EDGES.map((edge) => (
                    <span
                      key={edge}
                      className={`sticky-resize sticky-resize--${edge}`}
                      aria-hidden="true"
                      onPointerDown={(event) => startResize(event, note, edge)}
                      onPointerMove={moveResize}
                      onPointerUp={endResize}
                      onPointerCancel={endResize}
                    />
                  ))}
                </>
              ) : (
                <>
                  {note.title?.trim() ? <p className="sticky-title">{note.title}</p> : null}
                  <p className="sticky-text">{note.text}</p>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
