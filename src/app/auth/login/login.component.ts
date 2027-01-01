import { Component, ChangeDetectionStrategy, ElementRef, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { AuthActions } from '../../store/auth/auth.actions';
import { selectAuthLoading } from '../../store/auth/auth.selectors';
import { SignOutService } from '../../services/sign-out.service';
import { serverFaults } from '../server-faults';
import { FieldNoteComponent } from '../../components/field-note/field-note.component';
import { withNextStep } from '../../utils/http-error.utils';

/** What the API says when the name or the password is wrong, and what a bare 401 reads as. */
const REFUSED = ['Invalid credentials.', 'Please sign in again'];

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, FieldNoteComponent],
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginComponent {
  private readonly fb = inject(FormBuilder);
  private readonly store = inject(Store);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Why a change to the account signed the player out (MtgEngine#1200); said once. */
  readonly why = inject(SignOutService).take();

  form = this.fb.nonNullable.group({
    username: ['', Validators.required],
    password: ['', Validators.required],
    rememberMe: [true],
  });

  readonly loading = toSignal(this.store.select(selectAuthLoading));
  /** A refusal is about both fields and stands under Password; the rest is the form's. */
  private readonly server = serverFaults(this.form, (faults, said) =>
    REFUSED.includes(said)
      ? faults.say('password', 'That username or password is wrong.', true, 'username')
      : faults.sayForm(withNextStep(said)),
  );
  readonly faults = this.server.faults;
  /** The button was pressed with something missing. */
  private readonly attempted = signal(false);

  missing(field: 'username' | 'password'): boolean {
    return this.attempted() && !this.form.controls[field].value;
  }

  submit(): void {
    if (this.loading()) return;
    this.attempted.set(true);
    const { username, password, rememberMe } = this.form.getRawValue();
    if (this.form.invalid) {
      const first = username ? 'password' : 'username';
      this.host.nativeElement.querySelector<HTMLElement>('#' + first)?.focus();
      return;
    }
    this.server.sending();
    this.store.dispatch(AuthActions.login({ username, password, rememberMe }));
  }
}
