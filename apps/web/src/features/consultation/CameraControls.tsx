import type { CameraTarget } from '@vip/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../../ui';
import type { IconName } from '../../ui';

/**
 * Camera views on the patient ("Clinical Lens"). Choosing a view is purely local: it moves the
 * avatar's camera and nothing else. No request is sent, so looking somewhere is never a finding.
 */

const QUICK: readonly { target: CameraTarget; label: string; hint: string; icon: IconName }[] = [
  { target: 'patient', label: 'Patient', hint: 'Back to the consultation view', icon: 'user' },
  { target: 'face', label: 'Face', hint: 'Look at the face', icon: 'face' },
  { target: 'eyes', label: 'Eyes', hint: 'Look at the eyes', icon: 'eye' },
  { target: 'mouth', label: 'Mouth', hint: 'Look at the mouth', icon: 'mouth' },
  { target: 'hands', label: 'Hands', hint: 'Look at both hands', icon: 'hand' },
];

const MORE: readonly { target: CameraTarget; label: string }[] = [
  { target: 'upper-body', label: 'Upper body' },
  { target: 'full-body', label: 'Full body' },
  { target: 'neck', label: 'Neck' },
  { target: 'chest', label: 'Chest' },
  { target: 'abdomen', label: 'Abdomen' },
  { target: 'left-hand', label: 'Left hand' },
  { target: 'right-hand', label: 'Right hand' },
];

interface Props {
  /** Views the avatar can show. Nothing is rendered when it can show none. */
  available: readonly CameraTarget[];
  selected: CameraTarget;
  onSelect: (target: CameraTarget) => void;
  /** Automatic focus preference. `null` hides the switch (exam: always off). */
  autoFocus: boolean | null;
  onAutoFocus: (on: boolean) => void;
  disabled?: boolean;
}

export function CameraControls({ available, selected, onSelect, autoFocus, onAutoFocus, disabled = false }: Props) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null);
  const moreButton = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      moreButton.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const quick = QUICK.filter((item) => available.includes(item.target));
  const more = MORE.filter((item) => available.includes(item.target));
  if (quick.length === 0) return null;
  const moreSelected = more.some((item) => item.target === selected);

  return (
    <div ref={wrap} className="studio-lens glass" role="group" aria-label="Camera view" data-testid="camera-controls" data-camera={selected}>
      {quick.map((item) => (
        <button
          key={item.target}
          type="button"
          className="lens-btn"
          data-testid={`camera-${item.target}`}
          aria-pressed={selected === item.target}
          title={item.hint}
          disabled={disabled}
          onClick={() => onSelect(item.target)}
        >
          <Icon name={item.icon} size={18} />
          <span>{item.label}</span>
        </button>
      ))}
      {more.length > 0 || autoFocus !== null ? (
        <button
          ref={moreButton}
          type="button"
          className="lens-btn"
          data-testid="camera-more"
          aria-haspopup="true"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-pressed={moreSelected}
          title="More views"
          disabled={disabled}
          onClick={() => setOpen((value) => !value)}
        >
          <Icon name="layers" size={18} />
          <span>More</span>
        </button>
      ) : null}
      {open ? (
        <div id={menuId} className="lens-menu glass" role="group" aria-label="More camera views" data-testid="camera-menu">
          {more.map((item) => (
            <button
              key={item.target}
              type="button"
              className="lens-menu-item"
              data-testid={`camera-${item.target}`}
              aria-pressed={selected === item.target}
              onClick={() => {
                onSelect(item.target);
                setOpen(false);
                moreButton.current?.focus();
              }}
            >
              {item.label}
              {selected === item.target ? <Icon name="check" size={14} /> : null}
            </button>
          ))}
          {autoFocus !== null ? (
            <label className="lens-auto" title="The camera follows what the patient shows you, then returns. Picking a view yourself always wins.">
              <input type="checkbox" role="switch" checked={autoFocus} data-testid="camera-auto-focus" onChange={(event) => onAutoFocus(event.target.checked)} />
              <span>Automatic focus</span>
            </label>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
