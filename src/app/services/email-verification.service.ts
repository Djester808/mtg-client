import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { distinctUntilChanged, map, switchMap, tap } from 'rxjs';
import { AccountApiService, AccountDetails } from './account-api.service';
import { selectToken } from '../store/auth/auth.selectors';
import { ownerOf, sameSession } from './auth-storage';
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
  /**
   * When the server will send another code, and the session that asked. It outlives the window,
   * and counts for that session only.
   */
  private nextCode: { session: string | null; at: number } | null = null;
  /** The sign-in the page shows now. */
  private token: string | null = null;

  constructor() {
    inject(Store)
      .select(selectToken)
      .pipe(
        tap((token) => (this.token = token)),
        map(accountOf),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      // Also when one account signs in over another: nothing of the last one stays.
      .subscribe((account) => {
        this.clear();
        if (account !== null) this.refresh();
      });
  }

  /** The last read failed; the status stays unknown, which shows nothing rather than a wrong state. */
  readonly loadFailed = signal(false);

  /** Why it failed, for the message. */
  readonly loadReason = signal<LoadFailure | null>(null);

  /** A read is out. A failure stays until the answer, so its panel and focus stay. */
  readonly loading = signal(false);

  refresh() {
    const current = this.stillShown();
    this.loading.set(true);
    this.api.get().subscribe({
      next: (account) => {
        if (!current()) return;
        this.account.set(account);
        this.loadFailed.set(false);
        this.loading.set(false);
      },
      error: (err) => {
        if (!current()) return;
        this.loadReason.set(loadFailure(err));
        this.loadFailed.set(true);
        this.loading.set(false);
      },
    });
  }

  verify(code: string) {
    const current = this.stillShown();
    return this.api.verify(code).pipe(
      switchMap(() => this.api.get()),
      tap((account) => {
        if (current()) this.account.set(account);
      }),
      map((account) => account.emailVerified),
    );
  }

  resend() {
    const session = this.token;
    return this.api.resend().pipe(
      tap(({ retryAfterSeconds }) => {
        this.nextCode = { session, at: Date.now() + retryAfterSeconds * 1000 };
      }),
    );
  }

  /** Seconds still to wait before another code can be asked for. */
  resendWait(): number {
    const wait = this.nextCode;
    if (!wait || !sameSession(this.token, wait.session)) return 0;
    return Math.max(0, Math.ceil((wait.at - Date.now()) / 1000));
  }

  dismissBanner() {
    this.bannerDismissed.set(true);
  }

  /** Asked now, answered later: whether the page still shows the account that asked. */
  private stillShown(): () => boolean {
    const asked = accountOf(this.token);
    return () => accountOf(this.token) === asked;
  }

  private clear() {
    this.account.set(null);
    this.loadFailed.set(false);
    this.loading.set(false);
    this.bannerDismissed.set(false);
  }
}

/** The account a token names; a token that names none stands for itself. */
function accountOf(token: string | null): string | null {
  return ownerOf(() => token) ?? token;
}
