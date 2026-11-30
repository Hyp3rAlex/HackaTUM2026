import { useEffect } from 'react';
import type { RefObject } from 'react';

/**
 * Liquid glass for the small controls that float over the patient: an SVG displacement map, used as
 * a backdrop filter, bends what lies behind the rim. Only Chromium supports this; everywhere else,
 * and with reduced transparency, the frosted fill from the stylesheets stays.
 */
const TARGETS = '.studio-dock, .studio-mood, .studio-activity, .studio-lens';
const RIM_PX = 20;
const STRENGTH = 46;

/** Offset of the map at one pixel: 128 is neutral; towards the rim it points outwards. */
export function rimOffset(x: number, y: number, width: number, height: number): [number, number] {
  const radius = Math.min(width, height) / 2;
  const rim = Math.min(RIM_PX, radius);
  const dx = x - Math.min(Math.max(x, radius), width - radius);
  const dy = y - Math.min(Math.max(y, radius), height - radius);
  const length = Math.hypot(dx, dy) || 1;
  const distance = Math.max(0, radius - length);
  const bend = distance < rim ? (1 - distance / rim) ** 2 : 0;
  return [Math.round(128 - (dx / length) * bend * 127), Math.round(128 - (dy / length) * bend * 127)];
}

function mapFor(width: number, height: number): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [red, green] = rimOffset(x, y, width, height);
      image.data.set([red, green, 128, 255], (y * width + x) * 4);
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

function supported(): boolean {
  // Safari and Firefox accept the syntax but do not render url() filters on a backdrop.
  return 'userAgentData' in navigator && CSS.supports('backdrop-filter', 'url(#x)') && !window.matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)').matches;
}

/** Refracts the backdrop of the floating controls inside `root`. */
export function useLiquidGlass(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const host = root.current;
    if (!host || typeof ResizeObserver === 'undefined' || !supported()) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    host.append(svg);
    const ids = new Map<HTMLElement, string>();

    const draw = (element: HTMLElement): void => {
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const map = width > 0 && height > 0 ? mapFor(width, height) : null;
      if (!map) return;
      const id = ids.get(element) ?? `liquid-glass-${ids.size}`;
      ids.set(element, id);
      svg.querySelector(`#${id}`)?.remove();
      svg.insertAdjacentHTML(
        'beforeend',
        `<filter id="${id}" x="0" y="0" width="${width}" height="${height}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feImage href="${map}" x="0" y="0" width="${width}" height="${height}" result="map"/><feDisplacementMap in="SourceGraphic" in2="map" scale="${STRENGTH}" xChannelSelector="R" yChannelSelector="G"/></filter>`,
      );
      element.style.backdropFilter = `url(#${id}) blur(5px) saturate(170%) brightness(1.08)`;
    };

    const sizes = new ResizeObserver((entries) => entries.forEach((entry) => draw(entry.target as HTMLElement)));
    // The mood and the lens menu are mounted later than the room itself.
    const watch = (): void => {
      for (const element of host.querySelectorAll<HTMLElement>(TARGETS)) {
        if (ids.has(element)) continue;
        ids.set(element, `liquid-glass-${ids.size}`);
        sizes.observe(element);
      }
    };
    watch();
    const stage = host.querySelector('.studio-stage');
    const mounts = new MutationObserver(watch);
    if (stage) mounts.observe(stage, { childList: true });
    return () => {
      sizes.disconnect();
      mounts.disconnect();
      for (const element of ids.keys()) element.style.backdropFilter = '';
      svg.remove();
    };
  }, [root]);
}
