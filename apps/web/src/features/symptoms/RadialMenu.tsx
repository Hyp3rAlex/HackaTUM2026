import { useEffect, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '../../ui';
import { DESCRIPTOR_GROUP_LABEL, OTHER_DESCRIPTORS, PAIN_DESCRIPTORS, type DescriptorId, type SymptomDescriptor } from './descriptors';

export type MenuLayout = 'ring' | 'list';

/** Outer diameter of the ring in CSS pixels. The popover adds a legend underneath. */
export const RING_SIZE = 336;
/** Space the ring popover needs inside the atlas; below this the list is used. */
export const RING_MIN_WIDTH = 400;
export const RING_MIN_HEIGHT = RING_SIZE + 64;

const EDGE = 8;
const R = RING_SIZE / 2;
const OUTER = { r0: 110, r1: 166 };
const INNER = { r0: 50, r1: 106 };
const STEP = 45;
const GAP = 1.1;
/** Segments straddle neither the horizontal nor the vertical axis: that is where labels have least room. */
const OFFSET = STEP / 2;

const polar = (radius: number, degrees: number): [number, number] => {
  const radians = ((degrees - 90) * Math.PI) / 180;
  return [R + radius * Math.cos(radians), R + radius * Math.sin(radians)];
};
const fixed = (value: number): string => value.toFixed(2);

/** An annular sector, clockwise from the top. */
function sectorPath(r0: number, r1: number, from: number, to: number): string {
  const [ax, ay] = polar(r1, from);
  const [bx, by] = polar(r1, to);
  const [cx, cy] = polar(r0, to);
  const [dx, dy] = polar(r0, from);
  return `M${fixed(ax)} ${fixed(ay)}A${r1} ${r1} 0 0 1 ${fixed(bx)} ${fixed(by)}L${fixed(cx)} ${fixed(cy)}A${r0} ${r0} 0 0 0 ${fixed(dx)} ${fixed(dy)}Z`;
}

interface RadialMenuProps {
  regionLabel: string;
  layout: MenuLayout;
  /** Centre of the selected region, relative to the atlas root. */
  anchor: { x: number; y: number };
  /** Size of the atlas root: the menu is kept inside it. */
  bounds: { width: number; height: number };
  selected: DescriptorId | null;
  onPick: (id: DescriptorId) => void;
  /** `restoreFocus` is true when the menu was dismissed from the keyboard. */
  onClose: (restoreFocus: boolean) => void;
}

/**
 * Descriptor menu that opens at the selected region: a two-ring radial menu, or a plain list when
 * the atlas is too small for a ring. Both are the same controls with the same keyboard model.
 */
export function RadialMenu({ regionLabel, layout, anchor, bounds, selected, onPick, onClose }: RadialMenuProps) {
  const root = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Keep the popover inside the atlas, whatever its measured size.
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    const left = Math.max(EDGE, Math.min(anchor.x - width / 2, bounds.width - width - EDGE));
    const top = Math.max(EDGE, Math.min(anchor.y - height / 2, bounds.height - height - EDGE));
    node.style.left = `${Math.round(left)}px`;
    node.style.top = `${Math.round(top)}px`;
  }, [anchor.x, anchor.y, bounds.width, bounds.height, layout]);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const first = node.querySelector<HTMLElement>('[data-descriptor][aria-pressed="true"]') ?? node.querySelector<HTMLElement>('[data-descriptor]');
    first?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !node.contains(event.target)) closeRef.current(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, []);

  const items = (): HTMLElement[] => Array.from(root.current?.querySelectorAll<HTMLElement>('[data-descriptor]') ?? []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    const all = items();
    const index = all.findIndex((item) => item === document.activeElement);
    if (index < 0) return;
    const perGroup = PAIN_DESCRIPTORS.length;
    const group = index < perGroup ? 0 : 1;
    const within = index % perGroup;
    let next = -1;
    if (layout === 'ring') {
      // Left/right walk around a ring; up/down change ring at the same angle.
      if (event.key === 'ArrowRight') next = group * perGroup + ((within + 1) % perGroup);
      else if (event.key === 'ArrowLeft') next = group * perGroup + ((within - 1 + perGroup) % perGroup);
      else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') next = (1 - group) * perGroup + within;
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % all.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + all.length) % all.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = all.length - 1;
    if (next < 0) return;
    event.preventDefault();
    all[next]?.focus({ preventScroll: true });
  };

  const activate = (event: KeyboardEvent<SVGGElement>, id: DescriptorId) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onPick(id);
  };

  const segment = (descriptor: SymptomDescriptor, index: number, ring: typeof OUTER) => {
    const centre = index * STEP + OFFSET;
    const [tx, ty] = polar((ring.r0 + ring.r1) / 2, centre);
    const lines = descriptor.ring;
    const pressed = selected === descriptor.id;
    return (
      <g
        key={descriptor.id}
        role="button"
        tabIndex={0}
        aria-label={descriptor.label}
        aria-pressed={pressed}
        className={`atlas-seg atlas-seg--${descriptor.group}`}
        data-descriptor={descriptor.id}
        data-testid={`atlas-descriptor-${descriptor.id}`}
        onClick={() => onPick(descriptor.id)}
        onKeyDown={(event) => activate(event, descriptor.id)}
      >
        <path d={sectorPath(ring.r0, ring.r1, centre - STEP / 2 + GAP, centre + STEP / 2 - GAP)} />
        <text x={fixed(tx)} y={fixed(ty - (lines.length - 1) * 6.5)} textAnchor="middle" dominantBaseline="central" aria-hidden="true">
          {lines.map((line, row) => (
            <tspan key={line} x={fixed(tx)} dy={row === 0 ? 0 : 13}>
              {line}
            </tspan>
          ))}
        </text>
      </g>
    );
  };

  const listGroup = (title: string, group: readonly SymptomDescriptor[]) => (
    <div className="atlas-menu-group" role="group" aria-label={title}>
      <p className={`atlas-menu-title atlas-menu-title--${group[0]?.group ?? 'pain'}`}>{title}</p>
      <div className="atlas-menu-options">
        {group.map((descriptor) => (
          <button
            key={descriptor.id}
            type="button"
            className="atlas-option"
            aria-pressed={selected === descriptor.id}
            data-descriptor={descriptor.id}
            data-testid={`atlas-descriptor-${descriptor.id}`}
            onClick={() => onPick(descriptor.id)}
          >
            {descriptor.label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div
      ref={root}
      className={`atlas-menu atlas-menu--${layout}`}
      role="dialog"
      aria-label={`Describe the symptom: ${regionLabel}`}
      data-testid="atlas-menu"
      data-layout={layout}
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && !event.currentTarget.contains(next)) onClose(false);
      }}
    >
      {layout === 'ring' ? (
        <>
          <div className="atlas-ring" style={{ width: RING_SIZE, height: RING_SIZE }}>
            <svg viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} width={RING_SIZE} height={RING_SIZE}>
              <circle className="atlas-ring-plate" cx={R} cy={R} r={R - 0.5} />
              <g role="group" aria-label={`${DESCRIPTOR_GROUP_LABEL.pain}, outer ring`}>
                {PAIN_DESCRIPTORS.map((descriptor, index) => segment(descriptor, index, OUTER))}
              </g>
              <g role="group" aria-label={`${DESCRIPTOR_GROUP_LABEL.other}, inner ring`}>
                {OTHER_DESCRIPTORS.map((descriptor, index) => segment(descriptor, index, INNER))}
              </g>
            </svg>
            <div className="atlas-ring-centre">
              <span className="atlas-ring-label">{regionLabel}</span>
              <button type="button" className="atlas-ring-close" aria-label="Close the symptom menu" data-testid="atlas-menu-close" onClick={() => onClose(true)}>
                <Icon name="close" size={14} />
              </button>
            </div>
          </div>
          <p className="atlas-ring-legend" aria-hidden="true">
            <span className="atlas-key atlas-key--pain">Outer ring · {DESCRIPTOR_GROUP_LABEL.pain}</span>
            <span className="atlas-key atlas-key--other">Inner ring · {DESCRIPTOR_GROUP_LABEL.other}</span>
          </p>
        </>
      ) : (
        <>
          <div className="atlas-menu-head">
            <span className="atlas-menu-region">{regionLabel}</span>
            <button type="button" className="atlas-icon-btn" aria-label="Close the symptom menu" data-testid="atlas-menu-close" onClick={() => onClose(true)}>
              <Icon name="close" size={16} />
            </button>
          </div>
          {listGroup(DESCRIPTOR_GROUP_LABEL.pain, PAIN_DESCRIPTORS)}
          {listGroup(DESCRIPTOR_GROUP_LABEL.other, OTHER_DESCRIPTORS)}
        </>
      )}
    </div>
  );
}
