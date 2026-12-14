/**
 * The y of the fixed top bar's bottom edge, in CSS pixels: where the page starts.
 *
 * Read from the `--nav-top` token rather than hard-coded, so code that places things below
 * the bar agrees with every stylesheet that does, including on a notched phone where the bar
 * is taller by the safe-area inset. A probe pinned at `top: var(--nav-top)` lets the browser
 * resolve the calc(), which works wherever the token does (getComputedStyle on the custom
 * property itself would hand back the unresolved calc() text).
 */
export function navBarBottom(doc: Document): number {
  const probe = doc.createElement('div');
  probe.style.cssText = 'position: fixed; top: var(--nav-top, 0px); visibility: hidden';
  doc.body.appendChild(probe);
  const top = probe.getBoundingClientRect().top;
  probe.remove();
  return top;
}

/** The part of the viewport clear of the notch, the rounded corners and the home indicator. */
export interface SafeBox {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * The safe area in viewport coordinates, for code that places a fixed element itself (a
 * menu opened from TypeScript) and so cannot use the CSS `safe-area-padding` mixin. Read
 * through a probe inset by the four `--safe-*` tokens, the same way {@link navBarBottom}
 * resolves `--nav-top`.
 */
export function safeAreaBox(doc: Document): SafeBox {
  const probe = doc.createElement('div');
  probe.style.cssText =
    'position: fixed; visibility: hidden; pointer-events: none; ' +
    'inset: var(--safe-top, 0px) var(--safe-right, 0px) var(--safe-bottom, 0px) var(--safe-left, 0px)';
  doc.body.appendChild(probe);
  const { top, right, bottom, left } = probe.getBoundingClientRect();
  probe.remove();
  return { top, right, bottom, left };
}
