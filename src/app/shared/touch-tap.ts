/**
 * Whether a click on a card tile came from a finger.
 *
 * A tile answers a finger with its quantity sheet and a mouse with its description overlay
 * (MtgEngine#85, #244). The click says which pointer made it. A browser whose click is not
 * a PointerEvent falls back to the device question the stylesheet asks (`@include touch`,
 * `BreakpointsService.isTouch`), passed in so a spec can drive it.
 */
export function isTouchTap(e: MouseEvent, isTouchDevice: () => boolean): boolean {
  const pointerType = (e as Partial<PointerEvent>).pointerType;
  return pointerType === undefined ? isTouchDevice() : pointerType === 'touch';
}
