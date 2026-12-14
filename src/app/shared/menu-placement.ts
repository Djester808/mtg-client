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
}

export interface PlaceMenuOptions {
  /** Line the menu's left edge up with the anchor's left (start) or its right with the right (end). */
  align?: 'start' | 'end';
  /** Space between the anchor and the menu. */
  gap?: number;
  /** Space kept between the menu and the safe area's edge. */
  edge?: number;
}

/**
 * Places a fixed menu at its anchor, inside the safe area rather than the viewport: below the
 * anchor, or above it when it will not fit below and there is more room above. It never
 * crosses an edge of `safe`; when it cannot fit at all it keeps its edge and scrolls.
 *
 * Every menu that is positioned from TypeScript uses this, so they all agree on where a notch,
 * a rounded corner and the home indicator are. Pair it with `safeAreaBox(document)`.
 */
export function placeMenu(
  anchor: Anchor,
  size: { width: number; height: number },
  safe: SafeAreaBox,
  { align = 'start', gap = 4, edge = 8 }: PlaceMenuOptions = {},
): MenuPlacement {
  const minLeft = safe.left + edge;
  const maxLeft = safe.right - edge - size.width;
  const wanted = align === 'start' ? anchor.left : anchor.right - size.width;
  // max() last: a menu wider than the safe area keeps its left edge on screen.
  const left = Math.max(minLeft, Math.min(wanted, maxLeft));

  const below = safe.bottom - anchor.bottom - gap - edge;
  const above = anchor.top - safe.top - gap - edge;
  if (below < size.height && above > below) {
    // min(): an anchor down in the home indicator (a press at the foot of the screen) still
    // gets a menu that ends above it.
    const foot = Math.min(anchor.top - gap, safe.bottom - edge);
    const top = Math.max(safe.top + edge, foot - size.height);
    return { left, top, maxHeight: foot - top };
  }
  // max(): an anchor up under the top inset (a point at y 0) still opens below the inset.
  const top = Math.max(safe.top + edge, anchor.bottom + gap);
  return { left, top, maxHeight: safe.bottom - edge - top };
}
