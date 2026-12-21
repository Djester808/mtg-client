import { Viewport } from './card-modal-geometry';

/** The lens's diameter in CSS pixels, its border included; `.img-magnifier-lens` draws it. */
export const LENS_SIZE = 220;
const ZOOM = 3;

/**
 * The card window's magnifier (MtgEngine#740): where it sits, in CSS pixels from the viewport's
 * top left, and how the art behind it is scaled and shifted.
 */
export interface CardLens {
  x: number;
  y: number;
  bgX: number;
  bgY: number;
  bgWidth: number;
  bgHeight: number;
}

/** Centred on `at`, moved in only as far as it takes to keep the whole lens on the glass. */
function onGlass(at: number, glass: number): number {
  return Math.max(0, Math.min(at - LENS_SIZE / 2, glass - LENS_SIZE));
}

/** The lens for a pointer over the art. The point under the pointer is drawn at its centre. */
export function lensOver(
  pointer: { clientX: number; clientY: number },
  art: DOMRect,
  v: Viewport,
): CardLens {
  return {
    x: onGlass(pointer.clientX, v.width),
    y: onGlass(pointer.clientY, v.height),
    bgX: LENS_SIZE / 2 - (pointer.clientX - art.left) * ZOOM,
    bgY: LENS_SIZE / 2 - (pointer.clientY - art.top) * ZOOM,
    bgWidth: art.width * ZOOM,
    bgHeight: art.height * ZOOM,
  };
}
