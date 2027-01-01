import { Injectable, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { LoadFailure, needsSignIn } from '../utils/http-error.utils';

export interface RefusedAction {
  /** What did not happen. */
  heading: string;
  failure: LoadFailure;
  /** The comment it was on: its Sign in stands there, not at the top of the page. */
  at?: string;
}

/**
 * An action on a shared deck that an ended session refused. The control that sent it (a menu,
 * a report dialog) goes with the session, so the page shows the Sign in button in its place.
 */
@Injectable({ providedIn: 'root' })
export class SignInOffer {
  readonly refused = signal<RefusedAction | null>(null);

  /** True when `err` needs a session: the page now says so, and the caller says nothing more. */
  take(err: unknown, heading: string, words: string, at?: string): boolean {
    if (!(err instanceof HttpErrorResponse) || err.status !== 401) return false;
    this.refused.set({ heading, failure: needsSignIn(words), at });
    return true;
  }

  clear(): void {
    this.refused.set(null);
  }
}
