/**
 * Whether a click on a card tile came from a finger.
 *
 * Touch opens a quantity sheet. The page decides what a mouse click opens, for example
 * the collection card dialog (#367) or the deck's description overlay. A click that isn't
 * a PointerEvent falls back to the device question the stylesheet asks (`@include touch`,
 * `BreakpointsService.isTouch`), passed in so a spec can drive it.
 */
export function isTouchTap(e: MouseEvent, isTouchDevice: () => boolean): boolean {
  const pointerType = (e as Partial<PointerEvent>).pointerType;
  return pointerType === undefined ? isTouchDevice() : pointerType === 'touch';
}
