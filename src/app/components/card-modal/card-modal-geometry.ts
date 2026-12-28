/**
 * Where the card modal's desktop window sits and how big it is (MtgEngine#423).
 *
 * The window opened at a size taken from the viewport and never looked at the viewport
 * again, so narrowing the browser left its close button past the edge of the glass. Every
 * rule about its size lives here, so opening, the user's corner drag and a browser resize
 * cannot disagree about the limits.
 */

/** The window's box in CSS pixels, from the viewport's top left. */
export interface ModalBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Viewport {
  width: number;
  height: number;
}

/**
 * Where the user last put the window and the size they last gave it, if they did either.
 * Kept apart from the box on screen, so a narrow browser window that pulls the box in does
 * not move the user's own choice: widen the browser again and the window goes back to it.
 */
export interface UserGeometry {
  place?: { x: number; y: number };
  size?: { width: number; height: number };
}

/** The browser window, read when it is needed: a resize changes it under the modal. */
export function currentViewport(): Viewport {
  return { width: window.innerWidth, height: window.innerHeight };
}

function centred(width: number, height: number, v: Viewport): ModalBox {
  return {
    width,
    height,
    x: Math.max(0, (v.width - width) / 2),
    y: Math.max(0, (v.height - height) / 2),
  };
}

/** On short screens the viewport limit wins even over the opening and drag minimums. */
function cappedHeight(height: number, v: Viewport): number {
  return Math.min(Math.floor(v.height * 0.94), height);
}

/** Opening size: 92 % of the width up to 900, 85 % of the height held to 560–680 where it fits. Centred. */
export function openingBox(v: Viewport): ModalBox {
  return centred(
    Math.min(900, Math.floor(v.width * 0.92)),
    cappedHeight(Math.max(560, Math.min(680, Math.floor(v.height * 0.85))), v),
    v,
  );
}

/** The corner drag's limits: 680 px to 96 % wide, 520 px to 94 % tall. */
export function clampSize(width: number, height: number, v: Viewport): [number, number] {
  return [
    Math.max(680, Math.min(Math.floor(v.width * 0.96), width)),
    cappedHeight(Math.max(520, height), v),
  ];
}

/**
 * The window after the viewport changed. One the user left alone opens again at the new
 * size. A size the user chose is kept within the limits; so is a place the user chose, pulled
 * back far enough that the right and bottom edges are on the glass. Otherwise it is centred.
 * Both are read from the user's choice, never from the last box, so a squeeze is undone.
 */
export function refitBox(v: Viewport, user: UserGeometry): ModalBox {
  const opening = openingBox(v);
  const [width, height] = user.size
    ? clampSize(user.size.width, user.size.height, v)
    : [opening.width, opening.height];
  if (!user.place) return centred(width, height, v);
  return {
    width,
    height,
    x: Math.max(0, Math.min(user.place.x, v.width - width)),
    y: Math.max(0, Math.min(user.place.y, v.height - height)),
  };
}
