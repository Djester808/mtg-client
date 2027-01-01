import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { EmailVerificationService } from '../../services/email-verification.service';
import { FieldFaults } from '../../utils/field-faults';
import { LoadErrorComponent } from '../load-error/load-error.component';

/**
 * The verify-and-resend form. Feedback is shown inside the form, beside the buttons that
 * caused it: on a phone the page header is several screens away from here.
 */
@Component({
  selector: 'app-email-verification',
  standalone: true,
  imports: [CommonModule, FormsModule, LoadErrorComponent],
  templateUrl: './email-verification.component.html',
  styleUrls: [
    '../../account/account-security.component.scss',
    './email-verification.component.scss',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EmailVerificationComponent {
  readonly verification = inject(EmailVerificationService);
  readonly busy = signal(false);
  readonly faults = new FieldFaults();
  readonly notice = signal('');
  /** Seconds until the server will send another code; the resend button waits it out. */
  readonly retryIn = signal(0);
  code = '';
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopTimer());
  }

  verify() {
    if (this.busy()) return;
    this.start();
    this.verification.verify(this.code).subscribe({
      next: (verified) => {
        this.busy.set(false);
        this.code = '';
        if (verified) this.notice.set('Your email is verified.');
      },
      error: (error) => {
        this.busy.set(false);
        this.faults.set('verification-code', error, 'That code could not be checked. Try again.');
      },
    });
  }

  resend() {
    if (this.busy() || this.retryIn() > 0) return;
    this.start();
    this.verification.resend().subscribe({
      next: ({ sent, retryAfterSeconds }) => {
        this.busy.set(false);
        this.notice.set(
          sent
            ? 'We sent a new code. It replaces any earlier code and expires in 10 minutes.'
            : 'A code was sent less than a minute ago. Check your inbox and spam folder.',
        );
        this.countDown(retryAfterSeconds);
      },
      error: (error) => {
        this.busy.set(false);
        this.faults.set('verification-code', error, 'A new code could not be sent. Try again.');
      },
    });
  }

  private start() {
    this.busy.set(true);
    this.faults.clear();
    this.notice.set('');
  }

  private countDown(seconds: number) {
    this.stopTimer();
    this.retryIn.set(Math.max(0, seconds));
    if (this.retryIn() === 0) return;
    this.timer = setInterval(() => {
      this.retryIn.update((left) => left - 1);
      if (this.retryIn() <= 0) this.stopTimer();
    }, 1000);
  }

  private stopTimer() {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}
