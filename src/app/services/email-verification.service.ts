import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { asyncScheduler, distinctUntilChanged, map, observeOn, switchMap, tap } from 'rxjs';
import { AccountApiService, AccountDetails } from './account-api.service';
import { selectIsLoggedIn } from '../store/auth/auth.selectors';

export type EmailVerificationStatus = 'unknown' | 'verified' | 'unverified';

/**
 * The signed-in account's email verification status, as the server reports it.
 *
 * Loaded whenever a session starts and cleared when it ends, so the shell banner, the
 * Settings card and the verify form all read one answer. The status only ever comes from
 * `GET /api/account`: verifying re-reads it rather than assuming success meant "verified".
 */
@Injectable({ providedIn: 'root' })
export class EmailVerificationService {
  private readonly api = inject(AccountApiService);
  readonly account = signal<AccountDetails | null>(null);
  readonly status = computed<EmailVerificationStatus>(() => {
    const account = this.account();
    if (!account) return 'unknown';
    return account.emailVerified ? 'verified' : 'unverified';
  });
  /** The shell banner was put away for this session; the status itself is unchanged. */
  readonly bannerDismissed = signal(false);

  constructor() {
    inject(Store)
      .select(selectIsLoggedIn)
      // The store has the token one step before AuthEffects writes it to storage, which is
      // where the interceptor reads it; read a turn later or the first request goes unsigned.
      .pipe(distinctUntilChanged(), observeOn(asyncScheduler), takeUntilDestroyed())
      .subscribe((signedIn) => (signedIn ? this.refresh() : this.clear()));
  }

  /** The last read failed; the status stays unknown, which shows nothing rather than a wrong state. */
  readonly loadFailed = signal(false);

  refresh() {
    this.loadFailed.set(false);
    this.api.get().subscribe({
      next: (account) => this.account.set(account),
      error: () => this.loadFailed.set(true),
    });
  }

  verify(code: string) {
    return this.api.verify(code).pipe(
      switchMap(() => this.api.get()),
      tap((account) => this.account.set(account)),
      map((account) => account.emailVerified),
    );
  }

  resend() {
    return this.api.resend();
  }

  dismissBanner() {
    this.bannerDismissed.set(true);
  }

  private clear() {
    this.account.set(null);
    this.bannerDismissed.set(false);
  }
}
