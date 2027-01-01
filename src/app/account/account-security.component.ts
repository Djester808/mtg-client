import { AccountIdentityComponent } from '../components/account-identity/account-identity.component';
import { AccountNavComponent } from '../components/account-nav/account-nav.component';
import { AccountSafetyComponent } from './account-safety.component';
import { EmailVerificationComponent } from '../components/email-verification/email-verification.component';
import { ChangeDetectionStrategy, Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { Observable, forkJoin } from 'rxjs';
import { AccountApiService, AccountDetails, AccountSession } from '../services/account-api.service';
import { sameSession } from '../services/auth-storage';
import { OwnerDraftsService } from '../services/owner-drafts.service';
import { AuthActions } from '../store/auth/auth.actions';
import { describeHttpError, loadFailure, LoadFailure } from '../utils/http-error.utils';
import { LoadErrorComponent } from '../components/load-error/load-error.component';
import { FieldFaults } from '../utils/field-faults';

@Component({
  selector: 'app-account-security',
  standalone: true,
  imports: [
    AccountIdentityComponent,
    AccountNavComponent,
    AccountSafetyComponent,
    CommonModule,
    EmailVerificationComponent,
    FormsModule,
    RouterLink,
    LoadErrorComponent,
  ],
  templateUrl: './account-security.component.html',
  styleUrls: ['./account-security.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountSecurityComponent implements OnInit {
  readonly account = signal<AccountDetails | null>(null);
  readonly sessions = signal<AccountSession[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');
  /** Why the page's own read failed, with nothing to show yet. */
  readonly loadReason = signal<LoadFailure | null>(null);
  readonly notice = signal('');
  readonly faults = new FieldFaults();
  password = '';
  newPassword = '';
  email = '';
  deletePassword = '';
  deleteConfirmation = '';
  constructor(
    private api: AccountApiService,
    private store: Store,
    private page: OwnerDraftsService,
  ) {}
  ngOnInit() {
    this.load();
  }
  load(retrying = false) {
    this.busy.set(true);
    this.error.set('');
    // A retry keeps the panel, busy, so focus stays on its button.
    if (!retrying) this.loadReason.set(null);
    forkJoin({ account: this.api.get(), sessions: this.api.sessions() }).subscribe({
      next: ({ account, sessions }) => {
        this.account.set(account);
        this.sessions.set(sessions);
        this.loadReason.set(null);
        this.busy.set(false);
      },
      error: (error) => {
        // A reload over a shown account keeps it and says so in a line.
        if (this.account())
          this.error.set(describeHttpError(error, 'Account settings could not load.'));
        else this.loadReason.set(loadFailure(error));
        this.busy.set(false);
      },
    });
  }
  /** `field` names the input a failure is about; without one it is said above the sections. */
  run(
    request: Observable<void>,
    message: string,
    signOut = false,
    reload = false,
    field?: (reason: string) => string,
  ) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.faults.clear();
    this.notice.set('');
    const asked = this.page.token();
    request.subscribe({
      next: () => {
        this.busy.set(false);
        this.notice.set(message);
        this.password = '';
        this.newPassword = '';
        this.deletePassword = '';
        // A late answer must not end a sign-in made since.
        if (signOut) {
          if (sameSession(this.page.token(), asked)) this.store.dispatch(AuthActions.logout());
        } else if (reload) this.load();
      },
      error: (error) => {
        this.busy.set(false);
        const reason = describeHttpError(error, 'That change could not be saved.');
        if (field) this.faults.set(field(reason), error, reason);
        else this.error.set(reason);
      },
    });
  }
  changePassword() {
    this.run(
      this.api.changePassword(this.password, this.newPassword),
      'Password changed. Sign in again.',
      true,
      false,
      () => 'current-password',
    );
  }
  changeEmail() {
    this.run(
      this.api.changeEmail(this.password, this.email),
      'Email changed. Sign in and verify your new address.',
      true,
      false,
      // "Current password is incorrect." is about the password typed above.
      (reason) => (/password/i.test(reason) ? 'current-password' : 'new-email'),
    );
  }
  revoke(session: AccountSession) {
    this.run(this.api.revoke(session.id), 'Device signed out.', session.current, !session.current);
  }
  signOutAll() {
    this.run(this.api.signOutAll(), 'All devices signed out.', true);
  }
  /**
   * The typed name against the account's, character for character: a name may hold `+` or
   * brackets, so it is never read as a pattern.
   */
  confirmation(field: { touched: boolean | null }, username: string) {
    const value = this.deleteConfirmation;
    return { touched: field.touched, invalid: value !== username, value };
  }
  deleteAccount() {
    if (this.deleteConfirmation !== this.account()?.username || !this.deletePassword) return;
    this.run(
      this.api.delete(this.deletePassword),
      'Your account was deleted.',
      true,
      false,
      () => 'delete-password',
    );
  }
  trackSession(_index: number, session: AccountSession) {
    return session.id;
  }
}
