import { SafeAreaBox } from './shell-metrics';

/** A box in viewport coordinates: a trigger's getBoundingClientRect(), or a point (left = right). */
export interface Anchor {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where a position: fixed menu goes, in viewport coordinates. */
export interface MenuPlacement {
  left: number;
  top: number;
  /** The most it can grow before it has to scroll, so its foot stays inside the safe area. */
  maxHeight: number;
  /** The most it can widen before its right edge crosses the safe area's. */
  maxWidth: number;
  /**
   * When it opens upward, the y its bottom edge belongs at; null when it opens downward. A menu
   * whose height is not known pins here (CSS `bottom: clientHeight - bottom`) and grows up to
   * maxHeight, so it hugs the anchor at whatever height it renders.
   */
  bottom: number | null;
}

export interface PlaceMenuOptions {
  /** Line the menu's left edge up with the anchor's left (start) or its right with the right (end). */
  align?: 'start' | 'end';
  /** Space between the anchor and the menu. */
  gap?: number;
  /** Space kept between the menu and the safe area's edge. */
  edge?: number;
  /** The side it opens on when it fits there; the other one only when that has more room. */
  prefer?: 'below' | 'above';
  /**
   * Where neither side holds the menu, it lies over its anchor instead of scrolling in what
   * one side has left, inside the safe area all the same.
   */
  cover?: boolean;
}

/**
 * Places a fixed menu at its anchor, inside the safe area rather than the viewport: below the
 * anchor, or above it when it will not fit below and there is more room above (`prefer: 'above'`
 * turns the two round, for a menu whose anchor sits at the foot of a card). It never
 * crosses an edge of `safe`; when it cannot fit at all it keeps its edge and scrolls.
 *
 * Every menu that is positioned from TypeScript uses this, so they all agree on where a notch,
 * a rounded corner and the home indicator are. Pair it with `safeAreaBox(document)`.
 */
export function placeMenu(
  anchor: Anchor,
  size: { width: number; height?: number },
  safe: SafeAreaBox,
  { align = 'start', gap = 4, edge = 8, prefer, cover }: PlaceMenuOptions = {},
): MenuPlacement {
  const minLeft = safe.left + edge;
  const maxLeft = safe.right - edge - size.width;
  const wanted = align === 'start' ? anchor.left : anchor.right - size.width;
  // max() last: a menu wider than the safe area keeps its left edge on screen, and maxWidth
  // keeps its right edge there too.
  const left = Math.max(minLeft, Math.min(wanted, maxLeft));
  const maxWidth = Math.max(0, safe.right - edge - left);

  // No height: open on whichever side has more room (Infinity never fits below).
  const height = size.height ?? Infinity;
  const below = safe.bottom - anchor.bottom - gap - edge;
  const above = anchor.top - safe.top - gap - edge;
  const up =
    prefer === 'above' ? above >= height || above >= below : below < height && above > below;
  const ceiling = safe.top + edge;
  const room = safe.bottom - edge - ceiling;
  const side = Math.max(above, below);
  if (cover && size.height !== undefined && height > side && room > side) {
    const held = Math.min(height, room);
    const wanted = up ? anchor.top - gap - held : anchor.bottom + gap;
    const top = Math.max(ceiling, Math.min(wanted, safe.bottom - edge - held));
    return { left, top, maxHeight: held, maxWidth, bottom: up ? top + held : null };
  }
  if (up) {
    // min(): an anchor down in the home indicator (a press at the foot of the screen) still
    // gets a menu that ends above it.
    const foot = Math.min(anchor.top - gap, safe.bottom - edge);
    const top = Math.max(safe.top + edge, foot - height);
    return { left, top, maxHeight: Math.max(0, foot - top), maxWidth, bottom: foot };
  }
  // max(): an anchor up under the top inset (a point at y 0) still opens below the inset.
  const top = Math.max(safe.top + edge, anchor.bottom + gap);
  return { left, top, maxHeight: Math.max(0, safe.bottom - edge - top), maxWidth, bottom: null };
}

/** The least room under a toolbar button that is worth opening a panel into. */
const LEAST_ROOM = 240;

/**
 * Places a command-bar popover (Filters, View): `--top` 8 px under its trigger and `--room` the
 * height left there, where the panel scrolls. With less than LEAST_ROOM below (a sideways
 * phone) it goes to the top of the screen, so Done is on it (MtgEngine#406, #451). Called at
 * opening and on a window resize only: a pick never moves the panel (MtgEngine#1089).
 */
export function placeUnderTrigger(panel: HTMLElement, trigger: Element, edge = 8): void {
  const start = trigger.getBoundingClientRect().bottom + edge;
  const top = innerHeight - edge - start >= LEAST_ROOM ? start : edge;
  panel.style.setProperty('--top', top + 'px');
  panel.style.setProperty('--room', innerHeight - top - edge + 'px');
}
