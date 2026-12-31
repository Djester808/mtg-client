import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { EMPTY, Subscription, catchError, map, of, switchMap, throwError } from 'rxjs';
import { CardDto } from '../../models/card.models';
import { CardApiService } from '../../services/card-api.service';
import { buildTypeLine } from '../../utils/card.utils';
import { afterSearchPause, refusedQuery, neverReachedApi } from '../../utils/http-error.utils';

const FAILURES = {
  failed: 'The search failed.',
  unreachable: 'Can’t reach the server.',
  offline: 'You’re offline.',
};
type Lookup = { refusal: string } | 'editing' | 'searching' | keyof typeof FAILURES | CardDto[];

/** The rows drawn. One more is asked for, to know whether the name matched more. */
const SHOWN = 12;

/** One unverified reading. Editing or leaving cancels both stages of the lookup. */
@Injectable()
export class ScanSearch implements OnDestroy {
  private readonly api = inject(CardApiService);
  private request?: Subscription;
  readonly read = signal('');
  readonly query = signal('');
  readonly result = signal<Lookup>('editing');
  /** The person searched: a list, with no best guess. Only the read text's search has one. */
  private readonly own = signal(false);
  readonly refused = computed(() => {
    const result = this.result();
    return typeof result === 'object' && !Array.isArray(result);
  });
  readonly failed = computed(() => {
    const result = this.result();
    return typeof result === 'string' && result in FAILURES;
  });
  readonly rows = computed(() => {
    const cards = this.result();
    return Array.isArray(cards)
      ? cards.slice(0, SHOWN).map((card) => ({ card, type: buildTypeLine(card) }))
      : [];
  });
  /** Only a single hit is a guess: the first of several is wrong more often than not. */
  readonly guess = computed(() =>
    this.own() || this.rows().length !== 1 ? undefined : this.rows()[0],
  );
  /** The rows under the field: all of them, or those behind the guess. */
  readonly others = computed(() => this.rows().slice(this.guess() ? 1 : 0));
  readonly message = computed(() => {
    const result = this.result();
    if (result === 'editing') return '';
    if (result === 'searching') return 'Searching…';
    if (typeof result === 'string') return FAILURES[result];
    if (!Array.isArray(result)) return result.refusal;
    if (!result.length)
      return `No card is called “${this.query().trim()}”. Correct the name and search.`;
    const guess = this.guess();
    if (guess) return 'Best guess: ' + guess.card.name;
    if (result.length > SHOWN) return `First ${SHOWN} cards shown. Type more of the name.`;
    return result.length === 1 ? '1 card found' : `${result.length} cards found`;
  });
  /** What a screen reader hears: the read text goes with the answer to its own search. */
  readonly announcement = computed(() => {
    const message = this.message();
    return message && !this.own() ? `Read as “${this.read()}”. ${message}` : message;
  });

  start(name: string): void {
    this.read.set(name);
    this.edit(name);
    this.own.set(false);
    this.run();
  }

  edit(value: string): void {
    this.request?.unsubscribe();
    this.query.set(value);
    this.result.set('editing');
    this.own.set(true);
  }

  /** Search or Try again. A retry asks the same question, so it keeps the answer's form. */
  search(): void {
    if (this.refused() || this.result() === 'searching') return;
    if (!this.failed()) this.own.set(true);
    this.run();
  }

  private run(): void {
    const name = this.query().trim();
    if (!name) return;
    this.result.set('searching');
    // Only the single-card endpoint also handles misspellings, and only
    // there does a 404 mean no match.
    this.request = this.api
      .searchCards(name, SHOWN + 1)
      .pipe(
        afterSearchPause(),
        catchError((err) => {
          const refusal = refusedQuery(err);
          if (!refusal) throw err;
          this.result.set({ refusal });
          return EMPTY;
        }),
        switchMap((cards) =>
          cards.length
            ? of(cards)
            : this.api.getCardByName(name).pipe(
                map((card) => [card]),
                catchError((err) =>
                  err instanceof HttpErrorResponse && err.status === 404
                    ? of([])
                    : throwError(() => err),
                ),
              ),
        ),
      )
      .subscribe({
        next: (cards) => this.result.set(cards),
        error: (err) => this.result.set(failure(err)),
      });
  }

  reset(): void {
    this.read.set('');
    this.edit('');
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }
}

function failure(err: unknown): keyof typeof FAILURES {
  if (!navigator.onLine) return 'offline';
  return err instanceof HttpErrorResponse && neverReachedApi(err) ? 'unreachable' : 'failed';
}
