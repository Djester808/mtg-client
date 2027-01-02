import { Component, ChangeDetectionStrategy, ElementRef, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, FormBuilder, Validators, AbstractControl } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { AuthActions } from '../../store/auth/auth.actions';
import { HeldWhilePressed } from '../../utils/held-while-pressed';
import { selectAuthLoading } from '../../store/auth/auth.selectors';
import { serverFaults } from '../server-faults';
import { FieldNoteComponent } from '../../components/field-note/field-note.component';
import { TermsDialogComponent } from './terms-dialog.component';
import { withNextStep } from '../../utils/http-error.utils';

type Field = 'username' | 'email' | 'password';

const SENTENCES: Record<Field, string> = {
  username: 'Use 3–32 letters, numbers or underscores.',
  email: 'Enter an email like you@example.com.',
  password: 'Use 8 to 128 characters.',
};

/** Which field a sentence from the server is about, by the words it uses. */
const ABOUT: Record<Field, RegExp> = {
  username: /username/i,
  email: /e-?mail/i,
  password: /password/i,
};

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, FieldNoteComponent, TermsDialogComponent],
  templateUrl: './register.component.html',
  styleUrls: ['./register.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegisterComponent {
  private readonly fb = inject(FormBuilder);
  private readonly store = inject(Store);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  form = this.fb.nonNullable.group(
    {
      username: [
        '',
        [
          Validators.required,
          Validators.minLength(3),
          Validators.maxLength(32),
          Validators.pattern(/^[a-zA-Z0-9_]+$/),
        ],
      ],
      email: ['', [Validators.required, Validators.email]],
      confirmPassword: ['', Validators.required],
      acceptedTerms: [false, Validators.requiredTrue],
      password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(128)]],
    },
    {
      validators: (form: AbstractControl) =>
        form.get('password')?.value === form.get('confirmPassword')?.value
          ? null
          : { passwordMismatch: true },
    },
  );

  readonly loading = toSignal(this.store.select(selectAuthLoading));
  /** A sentence that names one field stands under it; none or two make it the form's. */
  private readonly server = serverFaults(this.form, (faults, said) => {
    const named = (Object.keys(ABOUT) as Field[]).filter((field) => ABOUT[field].test(said));
    if (named.length === 1) faults.say(named[0], said);
    else faults.sayForm(withNextStep(said));
  });
  readonly faults = this.server.faults;
  readonly termsOpen = signal(false);
  /** The button was pressed with something missing. */
  private readonly attempted = signal(false);
  private readonly sentences = new HeldWhilePressed();

  get passwordStrength(): string {
    const length = this.form.controls.password.value.length;
    return length < 8 ? 'Too short' : length < 10 ? 'Weak' : length < 14 ? 'Okay' : 'Strong';
  }

  /** What stands under Password while nothing is wrong. */
  get passwordHint(): string {
    return this.form.controls.password.value
      ? 'Password strength: ' + this.passwordStrength
      : '8 to 128 characters';
  }

  /** Confirm password has been left and the two passwords differ. */
  get showMismatch(): boolean {
    return this.sentences.see(
      'confirmPassword',
      this.form.controls.confirmPassword.touched && this.form.hasError('passwordMismatch'),
    );
  }

  /**
   * The field will not do, and either something was typed there and it was left, or the
   * button was pressed.
   */
  wrong(field: Field): boolean {
    const control = this.form.controls[field];
    return this.sentences.see(
      field,
      control.invalid && (this.attempted() || (control.touched && !!control.value)),
    );
  }

  /** The sentence under a field: its own rule first, else what the server said about it. */
  problem(field: Field): string | null {
    return this.wrong(field) ? SENTENCES[field] : this.faults.text(field) || null;
  }

  get confirmProblem(): string | null {
    if (this.attempted() && !this.form.controls.confirmPassword.value)
      return 'Enter the password again.';
    return this.showMismatch ? 'Passwords must match.' : null;
  }

  get termsMissing(): boolean {
    return this.attempted() && !this.form.controls.acceptedTerms.value;
  }

  submit(): void {
    if (this.loading()) return;
    this.attempted.set(true);
    if (this.form.invalid) {
      this.focusFirstWrong();
      return;
    }
    const { username, email, password, acceptedTerms } = this.form.getRawValue();
    this.server.sending();
    this.store.dispatch(AuthActions.register({ username, email, password, acceptedTerms }));
  }

  private focusFirstWrong(): void {
    const { controls } = this.form;
    const first = (['username', 'email', 'password'] as const).find((f) => controls[f].invalid);
    const confirm = !controls.confirmPassword.value || this.form.hasError('passwordMismatch');
    const name = first ?? (confirm ? 'confirmPassword' : 'acceptedTerms');
    this.host.nativeElement.querySelector<HTMLElement>(`[formcontrolname="${name}"]`)?.focus();
  }
}
