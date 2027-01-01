import { formatCount } from './format-count';
// Try again for the rows of an import file whose printings did not load (MtgEngine#1140).

import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import {
  CollectionImportPreviewDto,
  CollectionImportRowDto,
} from '../models/collection-import.models';
import { retryAfterSeconds, waitMs, withoutWait } from './http-error.utils';
import { foldName } from './collection-import';
import { keepLoaded, ownedCountsDiffer } from './import-counts';

/** The wait after a retry that left rows missing, so that Import keeps one of the requests. */
const HOLD_SECONDS = 15;

/** The retry button's hold, its refusal and the sentence said once after it. */
export class ImportRetry {
  readonly seconds = signal(0);
  /** A 429's wait, which holds Preview again too. */
  readonly limited = signal(false);
  readonly result = signal('');
  readonly error = signal('');
  readonly copies = copiesOf;
  private timer?: ReturnType<typeof setTimeout>;

  reset() {
    clearTimeout(this.timer);
    this.seconds.set(0);
    this.limited.set(false);
    this.clearSaid();
  }

  /** Try again keeps its own short hold; a 429 holds both buttons. */
  holds(retry: boolean): boolean {
    return retry ? !!this.seconds() : this.limited();
  }

  /** A new read starts with nothing said; a running hold goes on. */
  clearSaid() {
    this.result.set('');
    this.error.set('');
  }

  /** Says how a retry of `missing` went, and holds the button while some are still missing. */
  answered(missing: CollectionImportRowDto[], stillMissing: CollectionImportRowDto[]) {
    const left = new Set(stillMissing.map((row) => row.line));
    const loaded = copiesOf(missing.filter((row) => !left.has(row.line)));
    this.result.set(
      `${formatCount(loaded)} ${loaded === 1 ? 'card' : 'cards'} loaded, ${formatCount(copiesOf(stillMissing))} still missing`,
    );
    if (left.size) this.hold(HOLD_SECONDS);
  }

  /** A 429 holds the button for the header's wait, else the one its sentence names; `over`
   * runs when that wait ends. */
  refused(err: HttpErrorResponse, message: string, over: () => void) {
    if (err.status !== 429) return;
    const seconds = retryAfterSeconds(err.headers) ?? Math.ceil(waitMs(message) / 1000);
    // The countdown says how long; beside it the sentence must not repeat a number.
    if (this.error()) this.error.set(withoutWait(message));
    if (!seconds) return;
    this.limited.set(true);
    this.hold(seconds, over);
  }

  private hold(seconds: number, over?: () => void) {
    clearTimeout(this.timer);
    let until = Date.now() + seconds * 1000;
    let shown = seconds;
    const update = () => {
      // A clock set back would lengthen the wait: carry on from what was last shown.
      until = Math.min(until, Date.now() + shown * 1000);
      shown = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      this.seconds.set(shown);
      if (shown) this.timer = setTimeout(update, 1000);
      else {
        this.limited.set(false);
        this.error.set('');
        over?.();
      }
    };
    update();
  }
}

/** Copies, as "Saved N cards" counts them; a row can hold several. */
export function copiesOf(rows: CollectionImportRowDto[]): number {
  return rows.reduce((sum, row) => sum + row.quantity, 0);
}

/** What a second read shows, and whether it says something new about what is owned. */
export function secondRead(
  before: CollectionImportPreviewDto,
  preview: CollectionImportPreviewDto,
  retrying: boolean,
  stale: boolean,
) {
  // Only Try again keeps the rows: after a 409 Preview again must take the fresh ones.
  const rows = retrying ? keepLoaded(before.rows, preview.rows) : preview.rows;
  // A kept row keeps its place in the notice of new locations too.
  const names = [...(before.newLocations ?? []), ...(preview.newLocations ?? [])];
  // One location in the API's eyes is named once, in its first spelling.
  const newLocations = retrying
    ? names.filter((name, i) => names.findIndex((n) => foldName(n) === foldName(name)) === i)
    : preview.newLocations;
  return {
    preview: { ...preview, rows, newLocations },
    changed: stale || ownedCountsDiffer(before.rows, rows),
  };
}

/** Notes the reader's place before a second read is drawn; the returned call puts them back:
 * open sections, the scroll position of Try again, and focus if it was not moved. */
export function holdImportPlace(sheet: HTMLElement) {
  const find = (selector: string) => sheet.querySelector<HTMLElement>(selector);
  const button = find('.import-retry button');
  const top = button?.getBoundingClientRect().top;
  const sections = Array.from(sheet.querySelectorAll('details'), (section) => ({
    section,
    open: section.open,
  }));
  return (retried: { rowsLeft: boolean } | null) => {
    // A count crossing eight changes the default disclosure state. Keep the reader's choice.
    for (const { section, open } of sections) section.open = open;
    if (!retried) {
      // Without moving the list: the reader goes on from where they were.
      (find('.import-actions .import-primary:not(:disabled)') ?? find('[data-step-focus]'))?.focus({
        preventScroll: true,
      });
      return;
    }
    // The button while rows are left, else the heading of the section after it.
    const target = retried.rowsLeft
      ? button
      : (find('#import-missing, #import-bad, .import-ready summary') ??
        find('#import-choose, .import-counts summary') ??
        find('[data-step-focus]'));
    if (target && top !== undefined) {
      find('.import-body')!.scrollTop += target.getBoundingClientRect().top - top;
      // A reader who moved on keeps their place.
      const at = document.activeElement;
      if (!at || at === document.body || at === button) target.focus({ preventScroll: true });
    }
  };
}
