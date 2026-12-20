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

/** What the user has done to the window since it opened. */
export interface UserGeometry {
  moved: boolean;
  sized: boolean;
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

/** Opening size: 92 % of the width up to 900, 85 % of the height held to 560–680. Centred. */
export function openingBox(v: Viewport): ModalBox {
  return centred(
    Math.min(900, Math.floor(v.width * 0.92)),
    Math.max(560, Math.min(680, Math.floor(v.height * 0.85))),
    v,
  );
}

/** The corner drag's limits: 680 px to 96 % wide, 520 px to 94 % tall. */
export function clampSize(width: number, height: number, v: Viewport): [number, number] {
  return [
    Math.max(680, Math.min(Math.floor(v.width * 0.96), width)),
    Math.max(520, Math.min(Math.floor(v.height * 0.94), height)),
  ];
}

/**
 * The window after the viewport changed. One the user left alone opens again at the new
 * size. A size the user chose is kept within the limits; so is a place the user chose, pulled
 * back far enough that the right and bottom edges are on the glass. Otherwise it is centred.
 */
export function refitBox(box: ModalBox, v: Viewport, user: UserGeometry): ModalBox {
  const opening = openingBox(v);
  const [width, height] = user.sized
    ? clampSize(box.width, box.height, v)
    : [opening.width, opening.height];
  if (!user.moved) return centred(width, height, v);
  return {
    width,
    height,
    x: Math.max(0, Math.min(box.x, v.width - width)),
    y: Math.max(0, Math.min(box.y, v.height - height)),
  };
}
