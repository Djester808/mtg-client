import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  Output,
  inject,
  signal,
} from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { FieldNoteComponent } from '../../components/field-note/field-note.component';
import { EmailVerificationService } from '../../services/email-verification.service';
import { AccountDialogComponent } from './account-dialog.component';
import { AccountForm, Field } from './account-form';

const FAILED = 'That code could not be checked. Try again.';

@Component({
  selector: 'app-code-dialog',
  standalone: true,
  imports: [AccountDialogComponent, FieldNoteComponent, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './code-dialog.component.html',
  styleUrls: ['./account-fields.scss'],
})
export class CodeDialogComponent extends AccountForm {
  @Input({ required: true }) email = '';
  /** The server says the address is verified now. */
  @Output() readonly verified = new EventEmitter<void>();

  private readonly verification = inject(EmailVerificationService);
  readonly code = new Field('verification-code', 'Enter all six digits.', 'Enter all six digits.');
  readonly sending = signal(false);
  readonly notice = signal('');
  /** Seconds until the server will send another code; the button waits it out. */
  readonly retryIn = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    super();
    this.watch(this.code);
    inject(DestroyRef).onDestroy(() => this.stopTimer());
    this.countDown(this.verification.resendWait());
  }

  resend(): void {
    if (this.busy() || this.sending() || this.retryIn() > 0) return;
    this.notice.set('');
    this.run(
      this.verification.resend(),
      'A new code could not be sent. Try again.',
      () => 'verification-code',
      ({ sent, retryAfterSeconds }) => {
        this.notice.set(
          sent
            ? 'We sent a new code. It replaces any earlier code and expires in 10 minutes.'
            : 'A code was sent less than a minute ago. Check your inbox and spam folder.',
        );
        this.countDown(retryAfterSeconds);
      },
      this.sending,
    );
  }

  protected send(): void {
    this.notice.set('');
    this.run(
      this.verification.verify(this.code.control.value),
      FAILED,
      () => 'verification-code',
      (done) => {
        if (done) this.verified.emit();
        else this.faults.sayForm(FAILED);
      },
    );
  }

  private countDown(seconds: number): void {
    this.stopTimer();
    this.retryIn.set(Math.max(0, seconds));
    if (this.retryIn() === 0) return;
    this.timer = setInterval(() => {
      this.retryIn.update((left) => left - 1);
      if (this.retryIn() <= 0) this.stopTimer();
    }, 1000);
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}
