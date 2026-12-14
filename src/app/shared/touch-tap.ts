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

/**
 * A tap focuses nothing, so the sheet it opens would hand focus back to the page when it
 * closes. Focus the tapped tile's own open button (`CardOpenDirective`) first, so focus
 * returns to the card. Called from the tile's click handler, whose element holds the button.
 */
export function focusTappedCard(e: MouseEvent): void {
  const tile = e.currentTarget as HTMLElement | null;
  tile?.querySelector<HTMLElement>('.card-open')?.focus({ preventScroll: true });
}
