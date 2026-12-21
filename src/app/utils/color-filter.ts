/** Compare color identity (including abilities), never the casting cost. */
export const COLOR_MODES = ['includes', 'only', 'exactly'] as const;
export type ColorMode = (typeof COLOR_MODES)[number];

const WUBRG = 'WUBRG';

/** The colourless pip. Its own bucket, not a sixth colour — see below. */
const COLORLESS = 'C';

/** The multicolour pip. A cardinality question, not a membership one. */
const MULTICOLOR = 'M';

/**
 * This rule also lives in the API's ColorFilter.cs. Both implementations run
 * the same color-cases.json tests, so change them together.
 *
 * @param colorIdentity the card's colour identity, in any casing
 * @param selection the lit pips: any of W/U/B/R/G plus the pseudo-pips C and M
 */
export function matchesColorSelection(
  colorIdentity: readonly string[],
  selection: ReadonlySet<string>,
  mode: ColorMode = 'only',
): boolean {
  if (selection.size === 0) return true;

  if (!colorIdentity.length) return selection.has(COLORLESS);
  const identity = new Set(colorIdentity.map((c) => c.toUpperCase()));
  const multi = selection.has(MULTICOLOR);
  if (multi && identity.size < 2) return false;

  const colors = [...WUBRG].filter((c) => selection.has(c));
  if (!colors.length) return multi;
  if (mode === 'only') return [...identity].every((c) => selection.has(c));
  return (
    (mode === 'includes' || colors.length === identity.size) && colors.every((c) => identity.has(c))
  );
}

/**
 * The same selection as a search-query token (`c:rw`, `c:rwm`, `c:c`), for the callers that
 * filter server-side. Returns null when nothing is selected.
 *
 * The pseudo-pips ride along as letters — `m` and `c` are not colour letters, so there is
 * no ambiguity — which is what lets the server honour a combination like "multicolour,
 * within red and white" that the old one-token-wins encoding threw away.
 */
export function colorSelectionToken(selection: ReadonlySet<string>): string | null {
  if (selection.size === 0) return null;
  const order = [...WUBRG, COLORLESS, MULTICOLOR];
  const lit = order.filter((c) => selection.has(c));
  return lit.length > 0 ? `c:${lit.join('').toLowerCase()}` : null;
}
