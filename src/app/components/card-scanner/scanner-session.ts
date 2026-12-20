import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Actions, ofType } from '@ngrx/effects';
import { CollectionActions } from '../../store/collection/collection.actions';

/**
 * One opening of the scanner (MtgEngine#438): where its scans are filed, and its last word on
 * them. Provided by the scanner itself, so closing the scanner ends the session and the next
 * one starts at No location; it never files into an old box unasked.
 */
@Injectable()
export class ScannerSession {
  /** The "Filing into" location for every scan from here on, or null for none. */
  readonly location = signal<string | null>(null);
  /**
   * What became of the last add, or of the session's location. It stays through the next
   * scans until it changes, unlike the per-scan hint the camera rewrites.
   */
  readonly note = signal('');
  /**
   * Why the last add failed, or '' when it did not. Shown after the note but not announced
   * from it: the page's error toast reads the same text out, and it is in the accessibility
   * tree while the scanner is open, only out of sight under it.
   */
  readonly reason = signal('');
  /** Names of the cards sent this session whose add has not answered yet, oldest first. */
  private readonly adding: string[] = [];

  constructor() {
    // The scanner stays open after an add, over the page's toasts, so the session reports
    // each answer itself. Adds land in the order they were sent (the effect's concatMap).
    inject(Actions)
      .pipe(
        ofType(CollectionActions.addCardSuccess, CollectionActions.addCardFailure),
        takeUntilDestroyed(),
      )
      .subscribe((outcome) => {
        const name = this.adding.shift();
        if (name === undefined) return;
        const failed = 'error' in outcome;
        this.say(failed ? `${name} was not added.` : `${name} added.`, failed ? outcome.error : '');
      });
  }

  /** A card was sent to the collection. */
  sent(name: string): void {
    this.adding.push(name);
    this.say(`Adding ${name}…`);
  }

  /** A location was deleted: if it was the session's, later scans file nowhere, not into it. */
  removed(id: string): void {
    if (id !== this.location()) return;
    this.location.set(null);
    this.say('That location was deleted. New scans are filed in no location.');
  }

  private say(note: string, reason = ''): void {
    this.note.set(note);
    this.reason.set(reason);
  }
}
