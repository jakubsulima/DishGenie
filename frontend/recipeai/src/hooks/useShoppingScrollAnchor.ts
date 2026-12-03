import { useLayoutEffect, useRef } from 'react';

/** Keep the next visible row under the finger when a checked row moves to the basket. */
export default function useShoppingScrollAnchor() {
  const anchor = useRef<{ element: HTMLElement; top: number } | null>(null);
  useLayoutEffect(() => {
    const previous = anchor.current; anchor.current = null;
    if (previous?.element.isConnected && previous.element.getClientRects().length) {
      const offset = previous.element.getBoundingClientRect().top - previous.top;
      if (offset) window.scrollBy({ top: offset, behavior: 'instant' });
    }
  });
  return (id: string) => {
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-shopping-line]')).filter(row => row.getClientRects().length);
    const index = rows.findIndex(row => row.dataset.shoppingLine === id);
    if (index < 0) return;
    const neighbour = rows[index + 1] ?? rows[index - 1];
    if (neighbour) anchor.current = { element: neighbour, top: neighbour.getBoundingClientRect().top };
  };
}
