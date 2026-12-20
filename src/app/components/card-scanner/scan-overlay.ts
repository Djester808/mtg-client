/** A detected card's box, in video pixels. */
export interface CardRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Drawn when the stylesheet defines no `--accent`, and in forced colours: the user's own highlight colour. */
const FALLBACK_ACCENT = 'Highlight';
const FORCED_COLORS = '(forced-colors: active)';

const PAD = 10; // room around the detected region
const CORNER = 18; // length of each corner accent
const DASH = [10, 6];

/**
 * The app's accent as the canvas has to take it. A canvas cannot use `var()`, so the colour the
 * stylesheet gives `--accent` is read here at run time rather than written down a second time
 * in TypeScript, where it drifted from the app's palette once already (MtgEngine#568).
 */
export function readAccent(el: Element): string {
  // A canvas is not recoloured by forced colours, and `--accent` is the app's palette, which that
  // mode replaces everywhere else with system colours: draw in the system highlight instead.
  if (matchMedia(FORCED_COLORS).matches) return FALLBACK_ACCENT;
  return getComputedStyle(el).getPropertyValue('--accent').trim() || FALLBACK_ACCENT;
}

/**
 * Calls `onChange` with the colour again when the user turns forced colours on or off, or flips the
 * system light/dark scheme, while the camera is open. The frame loop never reads the style itself:
 * it draws the colour handed to it, so a style read happens once per change, not once per frame.
 * Returns the function that stops listening.
 */
export function watchAccent(el: Element, onChange: (accent: string) => void): () => void {
  const queries = [matchMedia(FORCED_COLORS), matchMedia('(prefers-color-scheme: dark)')];
  const update = () => onChange(readAccent(el));
  for (const q of queries) q.addEventListener('change', update);
  return () => {
    for (const q of queries) q.removeEventListener('change', update);
  };
}

/**
 * Draws the frame around the tracked card: a soft glow, the border (dashed and marching while a
 * scan is in flight) and the four corner accents, all in `accent`. A canvas stroke takes one
 * colour, so the glow and border get their strength from `globalAlpha`.
 */
export function drawScanFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  region: CardRegion | null,
  analyzing: boolean,
  accent: string,
  now: number,
): void {
  ctx.clearRect(0, 0, width, height);
  if (!region) return;

  const rx = Math.max(0, region.x - PAD);
  const ry = Math.max(0, region.y - PAD);
  const rw = Math.min(width - rx, region.w + PAD * 2);
  const rh = Math.min(height - ry, region.h + PAD * 2);

  ctx.save();
  ctx.strokeStyle = accent;

  // Glow
  ctx.globalAlpha = analyzing ? 0.4 : 0.2;
  ctx.lineWidth = 8;
  ctx.strokeRect(rx, ry, rw, rh);

  // Main border
  ctx.globalAlpha = analyzing ? 1 : 0.85;
  ctx.lineWidth = 2.5;
  if (analyzing) {
    ctx.setLineDash(DASH);
    ctx.lineDashOffset = (-now / 40) % 16;
  }
  ctx.strokeRect(rx, ry, rw, rh);
  ctx.setLineDash([]);

  // Corner accents
  ctx.globalAlpha = 1;
  ctx.lineWidth = 3;
  const corners = [
    [rx, ry, CORNER, CORNER],
    [rx + rw, ry, -CORNER, CORNER],
    [rx, ry + rh, CORNER, -CORNER],
    [rx + rw, ry + rh, -CORNER, -CORNER],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + dx, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy);
    ctx.stroke();
  }
  ctx.restore();
}
