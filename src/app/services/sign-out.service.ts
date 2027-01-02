import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { AuthActions } from '../store/auth/auth.actions';
import { sameSession } from './auth-storage';
import { OwnerDraftsService } from './owner-drafts.service';

/**
 * The sign-out that follows a change to the account (MtgEngine#1200), and the words the
 * sign-in page says about it: the page that asked is left, so its own message would be lost.
 */
@Injectable({ providedIn: 'root' })
export class SignOutService {
  private readonly store = inject(Store);
  private readonly page = inject(OwnerDraftsService);
  private note = '';

  /** The session that is about to ask for a change. Hand it to {@link after}. */
  asked(): string | null {
    return this.page.token();
  }

  /**
   * Ends the session once the server has made the change. A late answer must not end a sign-in
   * made since, and then says nothing (MtgEngine#1206).
   */
  after(asked: string | null, why: string): boolean {
    if (!sameSession(this.page.token(), asked)) return false;
    this.note = why;
    this.store.dispatch(AuthActions.logout());
    return true;
  }

  /** The words, once: the sign-in page that shows them takes them. */
  take(): string {
    const note = this.note;
    this.note = '';
    return note;
  }
}
