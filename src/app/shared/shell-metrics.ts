/**
 * Lets the browser resolve a position written in the shell tokens: a hidden fixed probe is
 * laid out with `css`, measured and removed. getComputedStyle on a custom property hands back
 * the unresolved calc() or env() text, so measuring a box is the only way to get pixels.
 */
function probeFixed(doc: Document, css: string): DOMRect {
  const probe = doc.createElement('div');
  probe.style.cssText = `position: fixed; visibility: hidden; ${css}`;
  doc.body.appendChild(probe);
  const box = probe.getBoundingClientRect();
  probe.remove();
  return box;
}

/**
 * The y of the fixed top bar's bottom edge, in CSS pixels: where the page starts.
 *
 * Read from the `--nav-top` token rather than hard-coded, so code that places things below
 * the bar agrees with every stylesheet that does, including on a notched phone where the bar
 * is taller by the safe-area inset.
 */
export function navBarBottom(doc: Document): number {
  return probeFixed(doc, 'top: var(--nav-top, 0px)').top;
}

/** The part of the screen clear of the notch, the rounded corners and the home indicator. */
export interface SafeAreaBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The safe area in viewport coordinates, from the `--safe-*` tokens. Anything placed from
 * TypeScript (a menu at a trigger) clamps to this box rather than to innerWidth/innerHeight,
 * which on a notched phone would let its edge sit under the glass. Without a notch, or in a
 * document without the tokens, it is the whole viewport.
 */
export function safeAreaBox(doc: Document): SafeAreaBox {
  const { left, top, right, bottom } = probeFixed(
    doc,
    'inset: var(--safe-top, 0px) var(--safe-right, 0px) var(--safe-bottom, 0px) var(--safe-left, 0px)',
  );
  return { left, top, right, bottom };
}
