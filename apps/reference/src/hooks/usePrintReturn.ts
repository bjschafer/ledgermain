import { useEffect } from "react";

import { takePrintReturn } from "../model/printReturn.js";

/**
 * Put the page back where the reader opened the print view from. Waits for
 * `ready` because the entry itself loads after the route change; the scroll
 * offset recorded at print time is only meaningful once that content is back.
 *
 * The scroll lands on the next frame so it runs after the page's own arrival
 * scrolling (a rules section deep link), and there is deliberately no cleanup:
 * StrictMode's throwaway first pass would otherwise cancel the only restore
 * after consuming the marker.
 */
export function usePrintReturn(ready: boolean, href: string): void {
  useEffect(() => {
    if (!ready) return;
    const scrollY = takePrintReturn(href);
    if (scrollY === null) return;
    requestAnimationFrame(() => {
      if (window.location.hash === href) window.scrollTo(0, scrollY);
    });
  }, [ready, href]);
}
