import { finishTotal } from '../../models/card-finishes';
import { ImportDeckResult } from '../../services/deck-api.service';

const skipped = 'Not added';
const changed = 'Added, but changed';
const check = 'Check in deck';
const reasons = new Map<string, [string, string]>([
  ['printingFallback', [changed, 'The requested printing was unavailable.']],
  [
    'extraCommander',
    [changed, 'The deck already has two commanders, so this card went into the main deck.'],
  ],
  [
    'commanderNotAllowed',
    [changed, 'This format has no commanders, so this card went into the main deck.'],
  ],
  ['sideboardGuess', [changed, 'We treated the second group of cards as the sideboard.']],
  ['companion', [skipped, 'Decks do not have a companion slot yet.']],
  ['quantity', [skipped, 'The number of copies must be between 1 and 99.']],
  ['finish', [skipped, 'This printing does not come in the requested finish.']],
  ['board', [skipped, 'We could not identify the board in this row.']],
  ['unmatched', [skipped, 'We could not find a matching card.']],
  ['invalid', [skipped, 'We could not read this card entry.']],
]);

interface Line {
  line: number;
  text: string;
  group: string;
  messages: string[];
}

/** A printing fallback can itself lack the requested finish. A refusal wins for the whole line. */
export function importReview(result: ImportDeckResult) {
  const lines = new Map<number, Line>();
  for (const { line, text, reason } of result.issues) {
    const [group, message] = reasons.get(reason) ?? [
      check,
      'Check this line against the imported deck.',
    ];
    const row: Line = lines.get(line) ?? { line, text, group, messages: [] };
    if (group === skipped) row.group = skipped;
    row.messages.push(message);
    lines.set(line, row);
  }
  const rows = Array.from(lines.values());
  const groups = [skipped, changed, check]
    .map((heading) => ({ heading, rows: rows.filter((r) => r.group === heading) }))
    .filter((g) => g.rows.length);
  // cardsResolved counts input lines, including multi-copy entries.
  const cards = result.deck.cards.reduce((n, row) => n + finishTotal(row), 0);
  const summary =
    cards +
    (cards === 1 ? ' card' : ' cards') +
    ' added. ' +
    lines.size +
    (lines.size === 1 ? ' line needs' : ' lines need') +
    ' a look.';
  return { summary, groups };
}
