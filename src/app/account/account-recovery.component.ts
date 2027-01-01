import { ChangeDetectionStrategy, Component, ElementRef, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, NgForm } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AccountApiService } from '../services/account-api.service';
import { HttpErrorResponse } from '@angular/common/http';
import { describeHttpError, withNextStep } from '../utils/http-error.utils';
import { FieldFaults } from '../utils/field-faults';
import { FieldNoteComponent } from '../components/field-note/field-note.component';

const EMAIL = 'Enter an email like you@example.com.';
const CODE = 'Enter all six digits.';
const PASSWORD = 'Use at least 8 characters.';

@Component({
  selector: 'app-account-recovery',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, FieldNoteComponent],
  templateUrl: './account-recovery.component.html',
  styleUrls: ['./account-recovery.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountRecoveryComponent {
  private readonly api = inject(AccountApiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly rules = { email: EMAIL, code: CODE, password: PASSWORD };
  email = '';
  code = '';
  password = '';
  readonly busy = signal(false);
  readonly requested = signal(false);
  readonly done = signal(false);
  /** A failed request is said under the field it was about. */
  readonly faults = new FieldFaults();
  readonly notice = signal('');
  /** A failure that is about no field (no answer, a wait, a fault), over the button. */
  readonly failure = signal('');

  send(form?: NgForm) {
    if (this.busy()) return;
    if (form?.invalid) {
      this.point('recovery-email', EMAIL);
      return;
    }
    this.busy.set(true);
    this.faults.clear();
    this.failure.set('');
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
        this.report('recovery-email', e, 'A reset code could not be requested.');
      },
    });
  }

  save(form?: NgForm) {
    if (this.busy()) return;
    if (form?.invalid) {
      if (form.controls['code']?.invalid) this.point('reset-code', CODE);
      else this.point('reset-password', PASSWORD);
      return;
    }
    this.busy.set(true);
    this.faults.clear();
    this.failure.set('');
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
        this.report(about, e, 'The password could not be reset.');
      },
    });
  }

  /** Only a refusal of what was typed belongs under a field. */
  private report(field: string, error: unknown, fallback: string) {
    const status = error instanceof HttpErrorResponse ? error.status : 0;
    if (status === 400 || status === 409) this.faults.set(field, error, fallback);
    else this.failure.set(withNextStep(describeHttpError(error, fallback)));
  }

  /** The button was pressed with this field missing or wrong: say so there and go to it. */
  private point(field: string, sentence: string) {
    this.faults.say(field, sentence);
    this.host.nativeElement.querySelector<HTMLElement>('#' + field)?.focus();
  }
}
