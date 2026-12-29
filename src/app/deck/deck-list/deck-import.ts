import { finishTotal } from '../../models/card-finishes';
import { ImportDeckResult } from '../../services/deck-api.service';

const skipped = 'Not added';
const changed = 'Added, but changed';
const check = 'Check in deck';
const reasons = new Map<string, [string, string]>([
  ['printingFallback', [changed, 'That printing doesn’t exist. The newest one was used.']],
  ['extraCommander', [changed, 'There are already two commanders. Kept in the main deck.']],
  ['commanderNotAllowed', [changed, 'This format has no commanders. Kept in the main deck.']],
  ['sideboardGuess', [changed, 'No sideboard heading. Moved to the sideboard.']],
  ['companion', [skipped, 'Decks have no companion slot yet.']],
  ['quantity', [skipped, 'A line takes 1 to 99 copies.']],
  ['finish', [skipped, 'This printing doesn’t come in that finish.']],
  ['board', [skipped, 'The row names an unknown board.']],
  ['unmatched', [skipped, 'No card has this name.']],
  ['invalid', [skipped, 'This line is not a card entry.']],
]);

// A fallback prefers a printing with the line's finish, so a refusal after one means none has it.
const noSuchPrinting = 'That printing doesn’t exist, and no other comes in that finish.';

interface Line {
  line: number;
  text: string;
  group: string;
  messages: string[];
}

/** A .dek line is an XML element: show its count and name, as a list line reads. */
function readable(text: string): string {
  if (!text.startsWith('<Cards ')) return text;
  const card = new DOMParser().parseFromString(text, 'text/xml').documentElement;
  const name = card.getAttribute('Name');
  return name ? `${card.getAttribute('Quantity')} ${name}` : text;
}

/** A printing fallback can itself lack the requested finish. A refusal wins for the whole line. */
export function importReview(result: ImportDeckResult) {
  const lines = new Map<number, Line>();
  for (const { line, text, reason } of result.issues) {
    const [group, message] = reasons.get(reason) ?? [check, 'Check this line in the deck.'];
    const row: Line = lines.get(line) ?? { line, text: readable(text), group, messages: [] };
    if (group === skipped) row.group = skipped;
    // A .dek row can report one reason for each of its cards.
    if (!row.messages.includes(message)) row.messages.push(message);
    lines.set(line, row);
  }
  const rows = Array.from(lines.values());
  // "The newest one was used" is untrue of a line that was then left out.
  const fallback = reasons.get('printingFallback')![1];
  const finish = reasons.get('finish')![1];
  for (const row of rows) {
    if (row.messages.includes(fallback) && row.messages.includes(finish))
      row.messages = [noSuchPrinting];
  }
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
