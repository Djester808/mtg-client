/**
 * Where an add-to-deck flight starts: captured by the component that owns the clicked
 * button (a search row, a suggestion row, the card modal) and carried on the add event,
 * so the component that owns the destination can run the flight.
 */
import { motionReduced } from './reorder-motion.directive';

export interface FlightSource {
  from: DOMRect;
  imageUrl: string | null;
}

/**
 * The art window inside a standard card frame, as a sub-rect of the frame. One source
 * of truth for the ghost normalization below and CardModalComponent.artRect().
 */
export function cardArtWindow(frame: DOMRect): DOMRect {
  return new DOMRect(
    frame.left + frame.width * 0.055,
    frame.top + frame.height * 0.11,
    frame.width * 0.89,
    frame.height * 0.43,
  );
}

/** The address of the picture a tile is showing; null while it loads or after it fails. */
export function shownArt(el: Element | null | undefined): string | null {
  const img = el?.querySelector<HTMLImageElement>('app-tile-art img:not(.pending)');
  return img?.complete && img.naturalWidth ? img.src : null;
}

/** The colour of a card shape that has no picture to show. */
export const PLAIN_CARD = '#1a1728';

/**
 * Flies a small ghost of a card image from one on-screen rect to another, then removes it.
 *
 * Used when a card is added to the deck from somewhere about to disappear (the card modal):
 * the ghost carries the card visually into the deck counter, so the add reads as motion
 * toward the deck rather than the modal simply vanishing.
 *
 * Resolves true when the flight ran to completion, false when it was skipped (missing
 * geometry or image, reduced-motion preference) or cancelled — so callers can gate a
 * follow-up flourish, like bumping the counter, on the ghost actually landing.
 */
export function flyCardGhost(opts: {
  from: DOMRect | null;
  to: DOMRect | null;
  imageUrl: string | null;
  /** A card that leaves its tile still flies with no picture, as a plain card shape. */
  plain?: boolean;
}): Promise<boolean> {
  let { from } = opts;
  const { to, imageUrl, plain } = opts;
  if (!from || !to || (!imageUrl && !plain) || from.width === 0) return Promise.resolve(false);
  if (motionReduced(document)) {
    return Promise.resolve(false);
  }

  // A portrait, card-shaped source (a row's full-card thumbnail) would fly the whole frame.
  // Shrink such rects to the frame's art window so every ghost is the artwork alone.
  if (from.height > from.width) {
    from = cardArtWindow(from);
  }

  const ghost = document.createElement('div');
  // Its layer, $z-flight in global.scss: over the dialog layer and a card modal raised over
  // it, so a card added from a row in Suggestions' Show more flies out of the dialog, not
  // under it (MtgEngine#700).
  ghost.className = 'fly-card-ghost';
  ghost.style.cssText = [
    'position: fixed',
    `left: ${from.left}px`,
    `top: ${from.top}px`,
    `width: ${from.width}px`,
    `height: ${from.height}px`,
    imageUrl ? `background-image: url("${imageUrl}")` : `background-color: ${PLAIN_CARD}`,
    'background-size: cover',
    'background-position: center',
    // A real card's corner radius scales with its width.
    `border-radius: ${from.width * 0.048}px`,
    'box-shadow: 0 12px 40px rgba(0, 0, 0, 0.55)',
    'pointer-events: none',
  ].join(';');
  document.body.appendChild(ghost);

  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const scale = 44 / from.width;

  return new Promise((resolve) => {
    const flight = ghost.animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        // Stay near-opaque for most of the flight — an early fade made the ghost easy to miss —
        // and only dissolve on the final approach into the counter.
        {
          transform: `translate(${dx * 0.72}px, ${dy * 0.72}px) scale(${0.28 + scale})`,
          opacity: 0.95,
          offset: 0.72,
        },
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0.2 },
      ],
      { duration: 680, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    flight.onfinish = () => {
      ghost.remove();
      resolve(true);
    };
    flight.oncancel = () => {
      ghost.remove();
      resolve(false);
    };
  });
}

/**
 * A landing target must actually be laid out on screen. Elements inside a collapsed
 * panel stay in the DOM with a degenerate rect — flying a ghost "there" strands it
 * mid-screen.
 */
export function visibleRect(el: Element | null): DOMRect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4 ? r : null;
}
