import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { distinctUntilChanged, map, switchMap, tap } from 'rxjs';
import { AccountApiService, AccountDetails } from './account-api.service';
import { selectIsLoggedIn } from '../store/auth/auth.selectors';
import { loadFailure, LoadFailure } from '../utils/http-error.utils';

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
  /** When the server will send another code. It outlives the window that asked. */
  private nextCodeAt = 0;

  constructor() {
    inject(Store)
      .select(selectIsLoggedIn)
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((signedIn) => (signedIn ? this.refresh() : this.clear()));
  }

  /** The last read failed; the status stays unknown, which shows nothing rather than a wrong state. */
  readonly loadFailed = signal(false);

  /** Why it failed, for the message. */
  readonly loadReason = signal<LoadFailure | null>(null);

  /** A read is out. A failure stays until the answer, so its panel and focus stay. */
  readonly loading = signal(false);

  refresh() {
    this.loading.set(true);
    this.api.get().subscribe({
      next: (account) => {
        this.account.set(account);
        this.loadFailed.set(false);
        this.loading.set(false);
      },
      error: (err) => {
        this.loadReason.set(loadFailure(err));
        this.loadFailed.set(true);
        this.loading.set(false);
      },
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
    return this.api.resend().pipe(
      tap(({ retryAfterSeconds }) => {
        this.nextCodeAt = Date.now() + retryAfterSeconds * 1000;
      }),
    );
  }

  /** Seconds still to wait before another code can be asked for. */
  resendWait(): number {
    return Math.max(0, Math.ceil((this.nextCodeAt - Date.now()) / 1000));
  }

  dismissBanner() {
    this.bannerDismissed.set(true);
  }

  private clear() {
    this.account.set(null);
    this.loadFailed.set(false);
    this.bannerDismissed.set(false);
    this.nextCodeAt = 0;
  }
}
