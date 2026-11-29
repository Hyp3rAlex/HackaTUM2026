import type { FactStatus } from '@vip/shared';
import type { IconName, Tone } from '../../ui';

export const fixed2 = (value: number): string => value.toFixed(2);

/** `+0.10`, `−0.15`, `±0.00` — a true minus sign, so the numbers line up and read correctly. */
export const signed = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : '±'}${Math.abs(rounded).toFixed(2)}`;
};

export const ms = (value: number | null | undefined): string => (value == null ? '—' : `${Math.round(value)} ms`);

export const STATUS_ORDER: readonly FactStatus[] = ['disclosed', 'hinted', 'locked', 'hidden', 'not_disclosable'];

/** Every status has its own tone, icon and wording, so it never depends on colour alone. */
export const STATUS_META: Record<FactStatus, { label: string; tone: Tone; icon: IconName }> = {
  disclosed: { label: 'Disclosed', tone: 'success', icon: 'check' },
  hinted: { label: 'Hinted', tone: 'warning', icon: 'eye' },
  locked: { label: 'Locked', tone: 'danger', icon: 'lock' },
  hidden: { label: 'Hidden', tone: 'neutral', icon: 'eyeOff' },
  not_disclosable: { label: 'Not disclosable', tone: 'muted', icon: 'close' },
};
