import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AccountApiService } from '../services/account-api.service';
import { describeHttpError } from '../utils/http-error.utils';
import { FieldFaults } from '../utils/field-faults';

@Component({
  selector: 'app-account-recovery',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `<div class="account-page account-recovery">
    <header>
      <img class="compleat-auth-logo" src="assets/brand/logo.png" alt="Compleat" />
      <h1>Reset your password</h1>
      <a routerLink="/login">Back to sign in</a>
    </header>
    <p role="status" class="account-notice" *ngIf="notice()">{{ notice() }}</p>
    <section *ngIf="!done()">
      <form #request="ngForm" (ngSubmit)="send()">
        <div class="field-group">
          <label class="field-label" for="recovery-email">Account email</label>
          <input
            class="email-field"
            id="recovery-email"
            name="email"
            type="email"
            email
            [(ngModel)]="email"
            (ngModelChange)="faults.changed('recovery-email')"
            #emailModel="ngModel"
            required
            maxlength="254"
            autocomplete="email"
            [attr.aria-invalid]="faults.bad('recovery-email', emailModel) || null"
            [attr.aria-describedby]="
              faults.text('recovery-email', emailModel, 'x') ? 'recovery-email-error' : null
            "
          />
          <p
            class="field-error"
            id="recovery-email-error"
            role="alert"
            *ngIf="
              faults.text(
                'recovery-email',
                emailModel,
                'Enter a full email address, like you@example.com.'
              ) as text
            "
          >
            <i class="bi bi-exclamation-circle" aria-hidden="true"></i><span>{{ text }}</span>
          </p>
        </div>
        <button [disabled]="busy() || request.invalid">
          {{ requested() ? 'Send another code' : 'Send reset code' }}
        </button>
      </form>
    </section>
    <section *ngIf="requested() && !done()">
      <form #reset="ngForm" (ngSubmit)="save()">
        <div class="field-group">
          <label class="field-label" for="reset-code">Six-digit code</label>
          <input
            class="code-field"
            id="reset-code"
            name="code"
            [(ngModel)]="code"
            (ngModelChange)="faults.changed('reset-code')"
            #codeModel="ngModel"
            required
            pattern="[0-9]{6}"
            maxlength="6"
            inputmode="numeric"
            autocomplete="one-time-code"
            [attr.aria-invalid]="faults.bad('reset-code', codeModel) || null"
            [attr.aria-describedby]="
              faults.text('reset-code', codeModel, 'x') ? 'reset-code-error' : null
            "
          />
          <p
            class="field-error"
            id="reset-code-error"
            role="alert"
            *ngIf="faults.text('reset-code', codeModel, 'Enter all six digits.') as text"
          >
            <i class="bi bi-exclamation-circle" aria-hidden="true"></i><span>{{ text }}</span>
          </p>
        </div>
        <div class="field-group">
          <label class="field-label" for="reset-password">New password</label>
          <input
            id="reset-password"
            name="password"
            [(ngModel)]="password"
            (ngModelChange)="faults.changed('reset-password')"
            #passwordModel="ngModel"
            type="password"
            required
            minlength="8"
            maxlength="128"
            autocomplete="new-password"
            [attr.aria-invalid]="faults.bad('reset-password', passwordModel) || null"
            [attr.aria-describedby]="
              faults.text('reset-password', passwordModel, 'x') ? 'reset-password-error' : null
            "
          />
          <p
            class="field-error"
            id="reset-password-error"
            role="alert"
            *ngIf="
              faults.text('reset-password', passwordModel, 'Use at least 8 characters.') as text
            "
          >
            <i class="bi bi-exclamation-circle" aria-hidden="true"></i><span>{{ text }}</span>
          </p>
        </div>
        <button [disabled]="busy() || reset.invalid">Reset password</button>
      </form>
    </section>
    <a *ngIf="done()" routerLink="/login">Sign in with your new password</a>
  </div>`,
  styleUrls: ['./account-security.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountRecoveryComponent {
  email = '';
  code = '';
  password = '';
  readonly busy = signal(false);
  readonly requested = signal(false);
  readonly done = signal(false);
  /** A failed request is said under the field it was about. */
  readonly faults = new FieldFaults();
  readonly notice = signal('');
  constructor(private api: AccountApiService) {}
  send() {
    if (this.busy()) return;
    this.busy.set(true);
    this.faults.clear();
    this.api.forgot(this.email).subscribe({
      next: () => {
        this.busy.set(false);
        this.requested.set(true);
        this.notice.set(
          'If that address has an account, a code has been sent. Check your inbox. Codes expire after 10 minutes.',
        );
      },
      error: (e) => {
        this.busy.set(false);
        this.faults.set('recovery-email', e, 'A reset code could not be requested.');
      },
    });
  }
  save() {
    if (this.busy()) return;
    this.busy.set(true);
    this.faults.clear();
    this.api.reset(this.email, this.code, this.password).subscribe({
      next: () => {
        this.busy.set(false);
        this.password = '';
        this.done.set(true);
        this.notice.set('Password changed. Your previous sessions are signed out.');
      },
      error: (e) => {
        this.busy.set(false);
        const about = /password/i.test(describeHttpError(e)) ? 'reset-password' : 'reset-code';
        this.faults.set(about, e, 'The password could not be reset.');
      },
    });
  }
}
