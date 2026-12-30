// Try again for the rows of an import file whose printings did not load (MtgEngine#1140).

import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { CollectionImportRowDto } from '../models/collection-import.models';
import { retryAfterSeconds, waitMs } from './http-error.utils';

/** The wait after a retry that left rows missing, so that Import keeps one of the requests. */
const HOLD_SECONDS = 15;

/** The retry button's hold, its refusal and the sentence said once after it. */
export class ImportRetry {
  readonly seconds = signal(0);
  readonly result = signal('');
  readonly error = signal('');
  private timer?: ReturnType<typeof setTimeout>;

  reset() {
    clearTimeout(this.timer);
    this.seconds.set(0);
    this.result.set('');
    this.error.set('');
  }

  /** Says how a retry of `missing` went, and holds the button while some are still missing. */
  answered(missing: CollectionImportRowDto[], stillMissing: CollectionImportRowDto[]) {
    const left = new Set(stillMissing.map((row) => row.line));
    const loaded = missing.filter((row) => !left.has(row.line)).length;
    this.result.set(
      `${loaded} ${loaded === 1 ? 'card' : 'cards'} loaded, ${left.size} still missing`,
    );
    if (left.size) this.hold(HOLD_SECONDS);
  }

  /** A 429 holds the button for the header's wait, else the one its sentence names. */
  refused(err: HttpErrorResponse, message: string) {
    if (err.status === 429)
      this.hold(retryAfterSeconds(err.headers) ?? Math.ceil(waitMs(message) / 1000));
  }

  private hold(seconds: number) {
    const until = Date.now() + seconds * 1000;
    const update = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      this.seconds.set(left);
      if (left) this.timer = setTimeout(update, 1000);
      else this.error.set('');
    };
    update();
  }
}

/**
 * Notes where the reader is in the sheet before the rows are read again. Call the answer once the
 * new rows are drawn: `retried` is null for a read that Try again did not ask for.
 */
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
      : (find('#import-missing, #import-bad, .import-ready h3') ??
        find('#import-choose, .import-counts h3') ??
        find('[data-step-focus]'));
    if (target && top !== undefined) {
      find('.import-body')!.scrollTop += target.getBoundingClientRect().top - top;
      target.focus({ preventScroll: true });
    }
  };
}
