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

/** What each symbol is called aloud. Numbers, {X} and unknown symbols are read as written. */
const SYMBOL_TEXT: Record<string, string> = {
  T: 'tap',
  Q: 'untap',
  E: 'energy',
  S: 'snow',
  W: 'white',
  U: 'blue',
  B: 'black',
  R: 'red',
  G: 'green',
  C: 'colorless',
  '∞': 'infinite',
  '½': 'one half',
  CHAOS: 'chaos',
  PW: 'planeswalker',
  P: 'pawprint',
  A: 'acorn',
  TK: 'ticket',
  D: 'land drop',
  L: 'legendary',
  H: 'Phyrexian',
  HW: 'half white',
  HR: 'half red',
};

/**
 * What a symbol may look like: a number, a short name, or a hybrid/Phyrexian pair or
 * triple — {W}, {20}, {1000000}, {CHAOS}, {2/W}, {G/U/P}, {∞}, {½}.
 *
 * This is a whitelist on purpose. The class and the spoken name go into attributes of HTML
 * that is trusted with `bypassSecurityTrustHtml`, and deck descriptions, forum posts and
 * profile comments are rendered through it — a symbol holding a quote once closed the
 * attribute and added an event handler (issue #23).
 */
const SYMBOL = '(?:[0-9A-Z]{1,7}|[∞½])(?:/[0-9A-Z]{1,3}){0,2}';
const SYMBOL_SYNTAX = new RegExp(`^${SYMBOL}$`);

/** One or more symbols with nothing between them: a cost, or a symbol in rules text. */
const SYMBOL_RUN = new RegExp(`(?:\\{${SYMBOL}\\})+`, 'gi');

/** The only shape a returned class may have. A last guard, whatever the table says. */
const SAFE_CLASS = /^ms-[a-z0-9-]+$/;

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

/** The words for one symbol: "2 generic", "white or blue", "Phyrexian green or blue". */
function symbolToText(sym: string): string {
  const halves = sym.split('/');
  const phyrexian = halves.length > 1 && /^p$/i.test(halves[halves.length - 1]);
  const words = (phyrexian ? halves.slice(0, -1) : halves).map((half) =>
    /^\d+$/.test(half) ? `${half} generic` : (SYMBOL_TEXT[half.toUpperCase()] ?? half),
  );
  return (phyrexian ? 'Phyrexian ' : '') + words.join(' or ');
}

/**
 * The words a screen reader is given in place of a cost's glyphs: "2 generic, white, blue".
 * The mana font draws a glyph as a Private Use character, which has no words of its own and
 * ends up in the name of the link or button around it (MtgEngine#714).
 */
export function symbolsToText(symbols: string[]): string {
  return symbols.map(symbolToText).join(', ');
}

/**
 * Replaces each well-formed `{…}` symbol in already-escaped HTML with its glyph. A brace
 * pair that is not symbol-shaped (spaces, punctuation, quotes) stays as the text it was,
 * so a user's `{not a symbol}` reads as written; a short word such as `{hello}` is
 * symbol-shaped and still renders as the colorless glyph. Shared by `oracleSymbols` and `manaCost`, which both trust the result.
 *
 * Symbols side by side are read as one image: the first glyph carries the words for all of
 * them and the rest are hidden. There is no element around them, because the hosts lay the
 * glyphs out themselves (a flex gap on one, a line of rules text on another).
 */
export function renderManaSymbols(escapedHtml: string): string {
  return escapedHtml.replace(SYMBOL_RUN, (run) => {
    const symbols = run.slice(1, -1).split('}{');
    return symbols
      .map((sym, i) => {
        const spoken = i
          ? 'aria-hidden="true"'
          : `role="img" aria-label="${symbolsToText(symbols)}"`;
        return `<i class="ms ms-cost ms-shadow ${symbolToClass(sym)}" ${spoken}></i>`;
      })
      .join('');
  });
}
