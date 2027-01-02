import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnInit,
  ViewChild,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AccountNavComponent } from '../components/account-nav/account-nav.component';
import { LoadErrorComponent } from '../components/load-error/load-error.component';
import { AccountApiService, AccountDetails, AccountSession } from '../services/account-api.service';
import { IntroState } from '../shared/intro-state';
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

  private reads = 0;
  private readonly api = inject(AccountApiService);
  private readonly cdr = inject(ChangeDetectorRef);
  /** The banner's link was followed and its target has not been focused yet. */
  private readonly arriving = signal(false);
  @ViewChild('verificationRow') private verificationRow?: ElementRef<HTMLElement>;

  constructor() {
    inject(ActivatedRoute)
      .fragment.pipe(takeUntilDestroyed())
      .subscribe((fragment) => this.arriving.set(fragment === VERIFY_FRAGMENT));
    // The target is there once the account is read, and can be focused once the intro, under
    // which the app is inert, is over.
    const intro = inject(IntroState).playing;
    effect(() => {
      if (this.arriving() && this.account() && !intro()) setTimeout(() => this.arrive());
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(retrying = false): void {
    this.loading.set(true);
    this.error.set('');
    // A retry keeps the panel, busy, so focus stays on its button.
    if (!retrying) this.loadReason.set(null);
    // Only the newest read counts: an older one may name a device signed out since.
    const read = ++this.reads;
    forkJoin({ account: this.api.get(), sessions: this.api.sessions() }).subscribe({
      next: ({ account, sessions }) => {
        if (read !== this.reads) return;
        if (!account.emailVerified) this.verification.set(true);
        this.account.set(account);
        this.sessions.set(sessions);
        this.loadReason.set(null);
        this.loading.set(false);
      },
      error: (error) => {
        if (read !== this.reads) return;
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

  /** Runs after the route has focused the heading, so this focus is the one that stays. */
  private arrive(): void {
    const row = this.verificationRow?.nativeElement;
    if (!row || !this.arriving()) return;
    this.arriving.set(false);
    row.scrollIntoView({ block: 'center' });
    (row.querySelector('button') ?? row).focus({ preventScroll: true });
  }
}
