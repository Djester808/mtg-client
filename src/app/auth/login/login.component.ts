import { Component, ChangeDetectionStrategy, ElementRef, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { AuthActions } from '../../store/auth/auth.actions';
import { selectAuthLoading, selectAuthError } from '../../store/auth/auth.selectors';
import { FieldNoteComponent } from '../../components/field-note/field-note.component';

/** What the API says when the name or the password is wrong. */
const REFUSED = 'Invalid credentials.';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, FieldNoteComponent],
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginComponent {
  private readonly fb = inject(FormBuilder);
  private readonly store = inject(Store);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  form = this.fb.nonNullable.group({
    username: ['', Validators.required],
    password: ['', Validators.required],
    rememberMe: [true],
  });

  readonly loading = toSignal(this.store.select(selectAuthLoading));
  error$ = this.store.select(selectAuthError);
  /** The button was pressed with something missing. */
  private readonly attempted = signal(false);

  missing(field: 'username' | 'password'): boolean {
    return this.attempted() && !this.form.controls[field].value;
  }

  refused(error: string | null): boolean {
    return error === REFUSED;
  }

  sentence(error: string | null): string | null {
    return this.refused(error) ? 'That username or password is wrong.' : error;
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
    this.store.dispatch(AuthActions.login({ username, password, rememberMe }));
  }
}
