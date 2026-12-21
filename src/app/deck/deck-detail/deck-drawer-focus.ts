/**
 * Where keyboard focus goes when a deck drawer closes (MtgEngine#660, WCAG 2.4.3).
 *
 * A drawer is closed by a button inside it or by Escape, and it leaves the page (inert at
 * once, hidden after its slide), so focus that was in it fell to `<body>` and the user had
 * to Tab in from the top of the page. It goes back to the toolbar button that opened it.
 */

export type DeckDrawer = 'stats' | 'commander' | 'mana' | 'suggest' | 'refine';

/** Each drawer's element on the page and the toolbar button that opens it. */
export const DECK_DRAWERS: Readonly<Record<DeckDrawer, { region: string; opener: string }>> = {
  stats: { region: '.side-panel', opener: '.tool-btn[title="Stats"]' },
  commander: { region: '.side-panel', opener: '.tool-btn--cmdr' },
  mana: { region: '.mana-panel-wrap', opener: '.tool-btn--mana' },
  suggest: { region: '.suggestions-panel-wrap', opener: '.tool-btn--suggest' },
  refine: { region: '.refine-panel-wrap', opener: '.tool-btn--refine' },
};

/** Any drawer button: where focus goes when the one that opened the drawer cannot take it. */
const ANY_OPENER = '.tool-btn';

/** The page's own heading, the last place focus can go: it names where the user is. */
const HEADING = 'h1';

/** Whether focus is inside the drawer, which is what makes its closing the drawer's to answer. */
export function focusIsInDrawer(host: HTMLElement, drawer: DeckDrawer): boolean {
  const region = host.querySelector(DECK_DRAWERS[drawer].region);
  const active = host.ownerDocument.activeElement;
  return !!region && !!active && region.contains(active);
}

/**
 * Whether this key press, inside a drawer, is the user asking to close it. Escape that
 * something inside already used (a menu, a dialog opened from the drawer) is not, and neither
 * is Escape in a field, where it is the field's to clear or cancel.
 */
export function closesDrawer(event: Event): boolean {
  if ((event as KeyboardEvent).key !== 'Escape' || event.defaultPrevented) return false;
  const target = event.target instanceof Element ? event.target : null;
  return !target?.closest('input, textarea, select, [role="dialog"], [role="menu"]');
}

/**
 * Puts focus on the button that opened `drawer`; when that cannot take it (it is disabled, or
 * not drawn on this screen) on another drawer button, and last on the page heading.
 */
export function returnFocusFromDrawer(host: HTMLElement, drawer: DeckDrawer): void {
  const doc = host.ownerDocument;
  const take = (el: HTMLElement): boolean => {
    // mutation-gate equivalent `false`: a hidden element cannot take focus, so the check below rejects it either way.
    if (!el.getClientRects().length) return false;
    el.focus({ preventScroll: true });
    return doc.activeElement === el;
  };
  const opener = DECK_DRAWERS[drawer].opener;
  const candidates = [
    ...Array.from(host.querySelectorAll<HTMLElement>(opener)),
    ...Array.from(host.querySelectorAll<HTMLElement>(ANY_OPENER)),
  ];
  if (candidates.some(take)) return;
  const heading = host.querySelector<HTMLElement>(HEADING);
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  take(heading);
}
