/**
 * The y of the fixed top bar's bottom edge, in CSS pixels: where the page starts.
 *
 * Read from the `--nav-top` token rather than measured or hard-coded, so code that places
 * things below the bar agrees with every stylesheet that does, including on a notched phone
 * where the bar is taller by the safe-area inset. `--nav-top` is registered as a `<length>`
 * in global.scss, which is what makes the computed value a plain "99px" here.
 */
export function navBarBottom(doc: Document): number {
  const view = doc.defaultView;
  if (!view) return 0;
  const value = parseFloat(
    view.getComputedStyle(doc.documentElement).getPropertyValue('--nav-top'),
  );
  return Number.isFinite(value) ? value : 0;
}
