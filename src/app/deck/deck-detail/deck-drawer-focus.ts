/**
 * Where keyboard focus goes when a deck drawer closes (MtgEngine#660, WCAG 2.4.3).
 *
 * A drawer is closed by a button inside it or by Escape, and it leaves the page (inert at
 * once, hidden after its slide), so focus that was in it fell to `<body>` and the user had
 * to Tab in from the top of the page. It goes back to the toolbar button that opened it.
 */

export type DeckDrawer =
  | 'stats'
  | 'commander'
  | 'notes'
  | 'rules'
  | 'tags'
  | 'mana'
  | 'suggest'
  | 'refine'
  | 'search';

const INSIGHTS = '.deck-insights-btn';
const MORE = '.deck-more-btn';

/** Each drawer's element on the page and the buttons that open it, best first. */
const DECK_DRAWERS: Readonly<Record<DeckDrawer, { region: string; openers: string[] }>> = {
  stats: { region: '.side-panel', openers: [INSIGHTS] },
  // The commander's button is drawn at every width, an icon on a phone; More is the fallback.
  commander: { region: '.side-panel', openers: ['.tool-btn--cmdr', MORE] },
  notes: { region: '.side-panel', openers: [MORE] },
  rules: { region: '.side-panel', openers: ['.deck-status-btn'] },
  tags: { region: '.side-panel', openers: ['.deck-tag-summary', MORE] },
  mana: { region: '.mana-panel-wrap', openers: [INSIGHTS] },
  suggest: { region: '.suggestions-panel-wrap', openers: [MORE] },
  refine: { region: '.refine-panel-wrap', openers: [MORE] },
  // The Add Cards panel: the header's button, or the empty board's.
  search: { region: 'app-card-search-panel', openers: ['.header-add-btn', '.add-btn-primary'] },
};

/** Where focus goes when the button that opened the drawer cannot take it. */
const ANY_OPENER = [INSIGHTS, MORE];

/** The page's own heading, the last place focus can go: it names where the user is. */
const HEADING = 'h1';

/** Whether focus is inside the drawer, which is what makes its closing the drawer's to answer. */
export function focusIsInDrawer(host: HTMLElement, drawer: DeckDrawer): boolean {
  const region = host.querySelector(DECK_DRAWERS[drawer].region);
  const active = host.ownerDocument.activeElement;
  return !!region && !!active && region.contains(active);
}

/**
 * Where Escape belongs to something inside the drawer: a field clears or cancels with it, and a
 * dialog, menu or list closes with it. An open select menu keeps focus on its trigger
 * (`aria-expanded`) and lifts its list out to `<body>`, and it hears Escape on the document,
 * after the drawer, so the trigger is what says the key is the menu's.
 */
const OWNS_ESCAPE = [
  'input',
  'textarea',
  'select',
  '[role="dialog"]:not(.side-panel)',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[aria-haspopup][aria-expanded="true"]',
].join(', ');

/**
 * Whether this key press, inside a drawer, is the user asking to close it. Escape that
 * something inside already used, or that belongs to a field or an open popup inside it, is not.
 */
export function closesDrawer(event: Event): boolean {
  if ((event as KeyboardEvent).key !== 'Escape' || event.defaultPrevented) return false;
  const target = event.target instanceof Element ? event.target : null;
  return !target?.closest(OWNS_ESCAPE);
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
  const candidates = [...DECK_DRAWERS[drawer].openers, ...ANY_OPENER].flatMap((selector) =>
    Array.from(host.querySelectorAll<HTMLElement>(selector)),
  );
  if (candidates.some(take)) return;
  const heading = host.querySelector<HTMLElement>(HEADING);
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  take(heading);
}
