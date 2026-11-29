import { useLayoutEffect } from 'react';
import type { DependencyList, RefObject } from 'react';

interface FitOptions {
  /** Below this window width the page keeps its normal scrolling layout. */
  minWidth?: number;
  minScale?: number;
  maxScale?: number;
}

/**
 * Scales an element with CSS `zoom` so it fills the visible height without scrolling: larger on
 * tall screens, smaller on short ones. Re-measures on window resize and whenever `deps` change.
 */
export function useFitToViewport(ref: RefObject<HTMLElement | null>, deps: DependencyList, options: FitOptions = {}) {
  const { minWidth = 1101, minScale = 0.62, maxScale = 1.4 } = options;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    const fit = () => {
      el.style.zoom = '';
      if (window.innerWidth < minWidth) return;

      const main = el.parentElement;
      const padBottom = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      const top = el.getBoundingClientRect().top + window.scrollY;
      // Anything the page shows below this element (e.g. the disclosure line) must fit too.
      let below = 0;
      for (let next = el.nextElementSibling; next; next = next.nextElementSibling) below += next.getBoundingClientRect().height;
      const available = window.innerHeight - top - padBottom - below;
      if (available <= 0) return;

      const heightAt = (scale: number) => {
        el.style.zoom = String(scale);
        return el.getBoundingClientRect().height;
      };

      // Wrapping changes with the width, so height is not linear in scale: search for the largest fit.
      let lo = minScale;
      let hi = maxScale;
      if (heightAt(hi) <= available) lo = hi;
      else {
        for (let i = 0; i < 8; i += 1) {
          const mid = (lo + hi) / 2;
          if (heightAt(mid) <= available) lo = mid;
          else hi = mid;
        }
      }
      el.style.zoom = String(Math.floor(lo * 100) / 100);
    };

    fit();
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    window.addEventListener('resize', onResize);
    void document.fonts?.ready.then(onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      el.style.zoom = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, minWidth, minScale, maxScale, ...deps]);
}
