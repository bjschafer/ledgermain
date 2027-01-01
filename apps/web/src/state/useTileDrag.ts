/**
 * Dragging a tile between the `[data-zone]` lists of Play's arrange mode.
 *
 * Pointer events rather than HTML drag and drop, which touch browsers support
 * poorly. The tile and the drop line move by direct style writes: every panel is
 * still mounted behind its tile, so a render per pointer move would redo the
 * whole tracker.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react";

import type { PlayPanelId, PlayZone } from "../model/playArrangement.js";

/** Travel before a press counts as a drag. */
const START_PX = 4;
/** Holding a tile this close to the top or bottom of the window scrolls the page. */
const EDGE_PX = 90;
const SCROLL_STEP_PX = 10;
/** Half the gap between two tiles, where the drop line sits. */
const HALF_GAP_PX = 4;

interface Drop {
  zone: PlayZone;
  before: PlayPanelId | null;
  line: { left: number; top: number; width: number };
}

/** How far `at` lies outside `lo`..`hi`, 0 when inside. */
function distance(at: number, lo: number, hi: number): number {
  return Math.max(lo - at, at - hi, 0);
}

/** The place nearest the pointer: closest column first, then closest zone in it. */
function findDrop(tile: HTMLElement, x: number, y: number): Drop | null {
  let zone: HTMLElement | null = null;
  let best = [Infinity, Infinity];
  for (const el of document.querySelectorAll<HTMLElement>("[data-zone]")) {
    const r = el.getBoundingClientRect();
    const dx = distance(x, r.left, r.right);
    const dy = distance(y, r.top, r.bottom);
    if (dx < best[0]! || (dx === best[0] && dy < best[1]!)) {
      zone = el;
      best = [dx, dy];
    }
  }
  if (!zone) return null;

  const rects = [...zone.querySelectorAll<HTMLElement>(".arrange-tile")]
    .filter((el) => el !== tile && el.offsetHeight > 0)
    .map((el) => ({ id: el.parentElement!.id as PlayPanelId, rect: el.getBoundingClientRect() }));
  const next = rects.find(({ rect }) => y < rect.top + rect.height / 2);
  const box = zone.getBoundingClientRect();
  const top = next
    ? next.rect.top - HALF_GAP_PX
    : (rects.at(-1)?.rect.bottom ?? box.top) + HALF_GAP_PX;
  return {
    zone: zone.dataset.zone as PlayZone,
    before: next?.id ?? null,
    line: { left: box.left, top, width: box.width },
  };
}

/**
 * Returns the tile's `onPointerDown`. A mouse drags from anywhere on the tile,
 * touch from its handle. A drag still going when `enabled` turns off is dropped.
 */
export function useTileDrag(
  enabled: boolean,
  onDrop: (id: PlayPanelId, zone: PlayZone, before: PlayPanelId | null) => void,
) {
  const abort = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (enabled) return () => abort.current?.();
  }, [enabled]);
  // A drag outlives renders: a second finger or the keyboard can move another panel meanwhile.
  const latestDrop = useRef(onDrop);
  useLayoutEffect(() => {
    latestDrop.current = onDrop;
  });

  return useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const target = e.target as Element;
    if (e.button !== 0 || target.closest("button")) return;
    if (e.pointerType !== "mouse" && !target.closest(".arrange-handle")) return;
    e.preventDefault();
    abort.current?.();

    const tile = e.currentTarget;
    const id = tile.parentElement!.id as PlayPanelId;
    const { pointerId } = e;
    const start = { x: e.clientX, y: e.clientY, scroll: window.scrollY };
    let at = { x: e.clientX, y: e.clientY };
    let drop: Drop | null = null;
    let line: HTMLElement | null = null;
    let frame = 0;

    const follow = () => {
      tile.style.transform = `translate(${at.x - start.x}px, ${
        at.y - start.y + window.scrollY - start.scroll
      }px)`;
      drop = findDrop(tile, at.x, at.y);
      if (!drop || !line) return;
      line.style.left = `${drop.line.left}px`;
      line.style.top = `${drop.line.top}px`;
      line.style.width = `${drop.line.width}px`;
    };
    const autoScroll = () => {
      const step =
        at.y < EDGE_PX ? -SCROLL_STEP_PX : at.y > window.innerHeight - EDGE_PX ? SCROLL_STEP_PX : 0;
      if (step) {
        window.scrollBy(0, step);
        follow();
      }
      frame = requestAnimationFrame(autoScroll);
    };
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      at = { x: move.clientX, y: move.clientY };
      if (!line) {
        if (Math.hypot(at.x - start.x, at.y - start.y) < START_PX) return;
        line = document.createElement("div");
        line.className = "arrange-drop-line";
        document.body.append(line);
        tile.classList.add("is-dragging");
        frame = requestAnimationFrame(autoScroll);
      }
      follow();
    };
    const finish = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      line?.remove();
      tile.classList.remove("is-dragging");
      tile.style.transform = "";
      abort.current = null;
    };
    const onUp = (up: PointerEvent) => {
      if (up.pointerId !== pointerId) return;
      // Something else may have moved since the pointer last did.
      if (line) follow();
      finish();
      if (drop) latestDrop.current(id, drop.zone, drop.before);
    };
    const onCancel = (cancel: PointerEvent) => {
      if (cancel.pointerId === pointerId) finish();
    };
    const onKey = (key: KeyboardEvent) => {
      if (key.key === "Escape") finish();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    abort.current = finish;
  }, []);
}
