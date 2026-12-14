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
