import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnInit,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AccountNavComponent } from '../components/account-nav/account-nav.component';
import { LoadErrorComponent } from '../components/load-error/load-error.component';
import { AccountApiService, AccountDetails, AccountSession } from '../services/account-api.service';
import { NeedsConnectionDirective } from '../shared/needs-connection.directive';
import { describeHttpError, loadFailure, LoadFailure } from '../utils/http-error.utils';
import { AccountDevicesComponent } from './account-devices.component';
import { AccountSafetyComponent } from './account-safety.component';
import { AccountVisibilityComponent } from './account-visibility.component';
import { CodeDialogComponent } from './dialogs/code-dialog.component';
import { DeleteDialogComponent } from './dialogs/delete-dialog.component';
import { EmailDialogComponent } from './dialogs/email-dialog.component';
import { PasswordDialogComponent } from './dialogs/password-dialog.component';
import { UsernameDialogComponent } from './dialogs/username-dialog.component';

/** The window that is open over the page, if any. */
export type AccountWindow = 'username' | 'password' | 'email' | 'code' | 'delete';

/** The address the shell's banner links to: /account/security#email-verification. */
const VERIFY_FRAGMENT = 'email-verification';

/**
 * Account & security (MtgEngine#1200): what is set, each with its action; a change is made in
 * a window of its own, so a password is typed only into the form that sends it.
 */
@Component({
  selector: 'app-account-security',
  standalone: true,
  imports: [
    AccountDevicesComponent,
    AccountNavComponent,
    AccountSafetyComponent,
    AccountVisibilityComponent,
    CodeDialogComponent,
    DeleteDialogComponent,
    EmailDialogComponent,
    LoadErrorComponent,
    NeedsConnectionDirective,
    PasswordDialogComponent,
    UsernameDialogComponent,
  ],
  templateUrl: './account-security.component.html',
  styleUrls: ['./account-security.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountSecurityComponent implements OnInit {
  readonly account = signal<AccountDetails | null>(null);
  readonly sessions = signal<AccountSession[]>([]);
  readonly loading = signal(false);
  /** A reload over a shown account that failed. */
  readonly error = signal('');
  /** Why the page's own read failed, with nothing to show yet. */
  readonly loadReason = signal<LoadFailure | null>(null);
  readonly window = signal<AccountWindow | null>(null);
  /** The address was not verified when the page opened: its row stays until the next visit. */
  readonly verification = signal(false);

  private readonly api = inject(AccountApiService);
  private readonly cdr = inject(ChangeDetectorRef);
  /** The link's target is looked for once, when the account has arrived. */
  private arriving = inject(ActivatedRoute).snapshot.fragment === VERIFY_FRAGMENT;
  @ViewChild('verificationRow') private verificationRow?: ElementRef<HTMLElement>;

  ngOnInit(): void {
    this.load();
  }

  load(retrying = false): void {
    this.loading.set(true);
    this.error.set('');
    // A retry keeps the panel, busy, so focus stays on its button.
    if (!retrying) this.loadReason.set(null);
    forkJoin({ account: this.api.get(), sessions: this.api.sessions() }).subscribe({
      next: ({ account, sessions }) => {
        if (!account.emailVerified) this.verification.set(true);
        this.account.set(account);
        this.sessions.set(sessions);
        this.loadReason.set(null);
        this.loading.set(false);
        this.arrive();
      },
      error: (error) => {
        // A reload over a shown account keeps it and says so in a line.
        if (this.account())
          this.error.set(describeHttpError(error, 'Account settings could not load.'));
        else this.loadReason.set(loadFailure(error));
        this.loading.set(false);
      },
    });
  }

  verified(): void {
    this.account.update((account) => account && { ...account, emailVerified: true });
    this.window.set(null);
    // The button that opened the window goes with this answer: the row takes the focus.
    this.cdr.detectChanges();
    this.verificationRow?.nativeElement.focus();
  }

  private arrive(): void {
    if (!this.arriving) return;
    this.arriving = false;
    this.cdr.detectChanges();
    const row = this.verificationRow?.nativeElement;
    if (!row) return;
    // After the route's own focus on the heading.
    setTimeout(() => {
      row.scrollIntoView({ block: 'center' });
      (row.querySelector('button') ?? row).focus({ preventScroll: true });
    });
  }
}
