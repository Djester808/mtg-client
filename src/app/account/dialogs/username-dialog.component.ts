import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { FieldNoteComponent } from '../../components/field-note/field-note.component';
import { AccountApiService } from '../../services/account-api.service';
import { AccountDialogComponent } from './account-dialog.component';
import { AccountForm, Field } from './account-form';

const RULE = 'Use 3–32 letters, numbers or underscores.';

@Component({
  selector: 'app-username-dialog',
  standalone: true,
  imports: [AccountDialogComponent, FieldNoteComponent, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './username-dialog.component.html',
  styleUrls: ['./account-fields.scss'],
})
export class UsernameDialogComponent extends AccountForm {
  private readonly api = inject(AccountApiService);
  readonly username = new Field('new-username', 'Enter a new username.', RULE);
  readonly password = new Field('username-password', 'Enter your current password.', '');
  readonly checking = signal(false);
  /** The name the server last called free, until the field holds another. */
  readonly free = signal('');

  constructor() {
    super();
    this.watch(this.username, this.password);
    this.username.control.valueChanges.subscribe(() => this.free.set(''));
  }

  check(): void {
    if (this.checking() || this.busy()) return;
    const name = this.username.control.value.trim();
    if (!this.username.ok) {
      this.faults.say('new-username', name ? RULE : this.username.missing, true);
      this.focus(this.username);
      return;
    }
    this.run(
      this.api.usernameAvailable(name),
      'Could not check that username.',
      () => 'new-username',
      ({ available }) => {
        if (this.username.control.value.trim() !== name) return;
        if (available) this.free.set(name);
        else this.faults.say('new-username', 'That username is taken.');
      },
      this.checking,
    );
  }

  protected send(): void {
    this.change(
      this.api.changeUsername(this.username.control.value.trim(), this.password.control.value),
      'Username changed. Sign in with your new name.',
      (reason) => (/password/i.test(reason) ? 'username-password' : 'new-username'),
    );
  }
}
