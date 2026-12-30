import { finishTotal } from '../../models/card-finishes';
import { ImportDeckResult } from '../../services/deck-api.service';

const skipped = 'Not added';
const changed = 'Added, but changed';
const check = 'Check in deck';
const reasons = new Map<string, [string, string]>([
  ['printingUnavailable', [changed, 'Printings didn’t load. Pick one in the deck.']],
  ['finishUnchecked', [skipped, 'The finish couldn’t be checked. Import this line again later.']],
  ['printingFallback', [changed, 'That printing doesn’t exist. The newest one was used.']],
  ['extraCommander', [changed, 'There are already two commanders. Kept in the main deck.']],
  ['commanderNotAllowed', [changed, 'This format has no commanders. Kept in the main deck.']],
  ['sideboardGuess', [changed, 'No sideboard heading. Moved to the sideboard.']],
  ['companion', [skipped, 'Decks have no companion slot yet.']],
  ['quantity', [skipped, 'A line takes 1 to 99 copies.']],
  ['finish', [skipped, 'That finish isn’t available for this printing.']],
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

/**
 * A .dek line is XML: show the count and name of each whole card element on it, as a list line
 * reads. A cut element, or a line with none, is never drawn as it came.
 */
function readable(text: string): string {
  if (!/^\s*<(\?xml|Deck|NetDeckID|PreconstructedDeckID|Cards)\b/.test(text)) return text;
  const cards = (text.match(/<Cards\b[^<>]*\/>/g) ?? []).flatMap((element) => {
    const card = new DOMParser().parseFromString(element, 'text/xml').documentElement;
    const name = card.getAttribute('Name');
    return name ? [`${card.getAttribute('Quantity')} ${name}`] : [];
  });
  return cards.join(', ') || 'A .dek entry';
}

/** What a toast says of an import whose window is not there to show it. */
export function importedNotice(result: ImportDeckResult): string {
  const lines = new Set((result.issues ?? []).map((issue) => issue.line)).size;
  const look = lines === 1 ? ' 1 line needs a look.' : ` ${lines} lines need a look.`;
  return `Imported “${result.deck.name}”.` + (lines ? look : '');
}

/** A printing fallback can itself lack the requested finish. A refusal wins for the whole line. */
export function importReview(result: ImportDeckResult) {
  const lines = new Map<number, Line>();
  for (const { line, text, reason, suggestion } of result.issues) {
    const [group, known] = reasons.get(reason) ?? [check, 'Check this line in the deck.'];
    const message =
      reason === 'unmatched' && suggestion
        ? `No card with this name. Did you mean ${suggestion}?`
        : known;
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
  const unavailable = reasons.get('printingUnavailable')![1];
  const unchecked = reasons.get('finishUnchecked')![1];
  for (const row of rows) {
    if (row.messages.includes(fallback) && row.messages.includes(finish))
      row.messages = [
        noSuchPrinting,
        ...row.messages.filter((m) => m !== fallback && m !== finish),
      ];
    // A .dek line can contain both added and skipped cards. Don't suggest importing both again.
    if (row.group === skipped && row.messages.includes(unavailable)) {
      row.messages = row.messages.map((message) => {
        if (message === unavailable)
          return 'Printings didn’t load. Pick one for the added card in the deck.';
        if (message === unchecked)
          return 'The finish couldn’t be checked. Import the skipped card again later.';
        return message;
      });
    }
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
