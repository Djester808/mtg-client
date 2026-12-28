/** A format a deck can be given: the value the API stores and the name the reader sees. */
export interface DeckFormat {
  value: string;
  label: string;
}

const named = (...labels: string[]): readonly DeckFormat[] =>
  labels.map((label) => ({ value: label.toLowerCase(), label }));

// The one list of formats (MtgEngine#844): New Deck, Import Deck, Set Format and the deck page's
// Format menu all draw it, so a format added here appears in all four.

/** Built around a commander or a signature pair. */
export const COMMANDER_STYLE_FORMATS = named('Commander', 'Brawl', 'Oathbreaker');

/** 60-card constructed. */
export const CONSTRUCTED_FORMATS = named(
  'Standard',
  'Pioneer',
  'Modern',
  'Legacy',
  'Vintage',
  'Pauper',
);

export const DECK_FORMATS: readonly DeckFormat[] = [
  ...COMMANDER_STYLE_FORMATS,
  ...CONSTRUCTED_FORMATS,
];
