import { Fragment, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

interface RadioCardsProps<T> {
  items: readonly T[];
  selectedId: string | null;
  getId: (item: T) => string;
  onSelect: (item: T) => void;
  /** Id of the element that names the group. */
  labelledBy: string;
  /** `data-testid` of each card is `<testIdPrefix>-<id>`. */
  testIdPrefix: string;
  className?: string;
  cardClassName?: string;
  /** Extra class for one card, e.g. to place it in a grid column. */
  getCardClassName?: (item: T) => string | undefined;
  /** Something to show before a card inside the group, e.g. a heading for the cards that follow. */
  renderBefore?: (item: T) => ReactNode;
  children: (item: T, checked: boolean) => ReactNode;
}

/** Radio group of cards following the WAI-ARIA pattern: one tab stop, arrow keys move and select. */
export function RadioCards<T>({ items, selectedId, getId, onSelect, labelledBy, testIdPrefix, className, cardClassName, getCardClassName, renderBefore, children }: RadioCardsProps<T>) {
  const group = useRef<HTMLDivElement | null>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0 || items.length === 0) return;
    event.preventDefault();
    const current = Math.max(0, items.findIndex((item) => getId(item) === selectedId));
    const next = (current + step + items.length) % items.length;
    const target = items[next];
    if (target === undefined) return;
    onSelect(target);
    group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };
  return (
    <div ref={group} className={className} role="radiogroup" aria-labelledby={labelledBy} onKeyDown={onKeyDown}>
      {items.map((item) => {
        const id = getId(item);
        const checked = id === selectedId;
        const card = (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked || (selectedId === null && item === items[0]) ? 0 : -1}
            className={`setup-card${checked ? ' setup-card--selected' : ''}${cardClassName ? ` ${cardClassName}` : ''}${getCardClassName?.(item) ? ` ${getCardClassName(item)}` : ''}`}
            data-testid={`${testIdPrefix}-${id}`}
            onClick={() => onSelect(item)}
          >
            <span className="setup-card-mark" aria-hidden="true" />
            {children(item, checked)}
          </button>
        );
        const before = renderBefore?.(item);
        // A fragment keeps the heading next to its first card without adding a tab stop.
        return before ? (
          <Fragment key={id}>
            {before}
            {card}
          </Fragment>
        ) : (
          card
        );
      })}
    </div>
  );
}
