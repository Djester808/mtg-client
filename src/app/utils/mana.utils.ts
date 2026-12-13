/**
 * The single mana-symbol → mana-font CSS class mapping.
 *
 * Previously implemented three times; the copies had drifted, and the naive one
 * (lowercase + strip slashes) rendered {T} as the nonexistent `ms-t` instead of
 * `ms-tap` on the commander pages. Every renderer of `{X}`-style symbols goes
 * through here.
 */
const SYMBOL_CLASS: Record<string, string> = {
  T: 'ms-tap',
  Q: 'ms-untap',
  E: 'ms-e',
  S: 'ms-s',
  W: 'ms-w',
  U: 'ms-u',
  B: 'ms-b',
  R: 'ms-r',
  G: 'ms-g',
  C: 'ms-c',
  X: 'ms-x',
  Y: 'ms-y',
  Z: 'ms-z',
  '∞': 'ms-infinity',
  '½': 'ms-1-2',
  CHAOS: 'ms-chaos',
  PW: 'ms-planeswalker',
};

/**
 * What a symbol may look like: a number, a short name, or a hybrid/Phyrexian pair or
 * triple — {W}, {20}, {1000000}, {CHAOS}, {2/W}, {G/U/P}, {∞}, {½}.
 *
 * This is a whitelist on purpose. The class goes into a `class="…"` attribute of HTML
 * that is trusted with `bypassSecurityTrustHtml`, and deck descriptions, forum posts and
 * profile comments are rendered through it — a symbol holding a quote once closed the
 * attribute and added an event handler (issue #23).
 */
const SYMBOL_SYNTAX = /^(?:[0-9A-Z]{1,7}|[∞½])(?:\/[0-9A-Z]{1,3}){0,2}$/;

/** The only shape a returned class may have. A last guard, whatever the table says. */
const SAFE_CLASS = /^ms-[a-z0-9-]+$/;

/** True when the inside of a `{…}` is a well-formed symbol rather than ordinary text. */
export function isManaSymbol(sym: string): boolean {
  return SYMBOL_SYNTAX.test(sym.toUpperCase());
}

/**
 * Maps the inside of a `{…}` symbol (e.g. "T", "2/W", "W/P") to its ms-* class. Always
 * returns a value matching `^ms-[a-z0-9-]+$`; anything else falls back to colorless.
 */
export function symbolToClass(sym: string): string {
  const up = sym.toUpperCase();
  if (!SYMBOL_SYNTAX.test(up)) return 'ms-c';

  let cls = SYMBOL_CLASS[up];
  // Generic mana {0}–{20}, and the un-set numbers {100} and {1000000}.
  if (!cls && /^\d+$/.test(up)) cls = `ms-${up}`;
  // Hybrid/phyrexian: {W/U}, {2/W}, {W/P}, {G/U/P}.
  if (!cls && up.includes('/')) cls = `ms-${up.replace(/\//g, '').toLowerCase()}`;

  return cls && SAFE_CLASS.test(cls) ? cls : 'ms-c';
}

/**
 * Replaces each well-formed `{…}` symbol in already-escaped HTML with its glyph. A brace
 * pair that is not symbol-shaped (spaces, punctuation, quotes) stays as the text it was,
 * so a user's `{not a symbol}` reads as written; a short word such as `{hello}` is
 * symbol-shaped and still renders as the colorless glyph. Shared by `oracleSymbols` and `manaCost`, which both trust the result.
 */
export function renderManaSymbols(escapedHtml: string): string {
  return escapedHtml.replace(/\{([^{}]+)\}/g, (whole, sym: string) =>
    isManaSymbol(sym) ? `<i class="ms ms-cost ms-shadow ${symbolToClass(sym)}"></i>` : whole,
  );
}
