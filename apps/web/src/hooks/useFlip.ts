import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Glides an element from where it was to where the new layout puts it. */
export function useFlip(ref: RefObject<HTMLElement | null>, layout: string): void {
  const previous = useRef<{ layout: string; rect: DOMRect } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const before = previous.current;
    if (
      before &&
      before.layout !== layout &&
      before.rect.height &&
      rect.height &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const x = before.rect.left - rect.left;
      const y = before.rect.bottom - rect.bottom;
      element.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], {
        duration: 750,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      });
    }
    previous.current = { layout, rect };
  });
}
