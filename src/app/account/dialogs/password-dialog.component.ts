import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { FieldNoteComponent } from '../../components/field-note/field-note.component';
import { AccountApiService } from '../../services/account-api.service';
import { AccountDialogComponent } from './account-dialog.component';
import { AccountForm, Field } from './account-form';

@Component({
  selector: 'app-password-dialog',
  standalone: true,
  imports: [AccountDialogComponent, FieldNoteComponent, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './password-dialog.component.html',
  styleUrls: ['./account-fields.scss'],
})
export class PasswordDialogComponent extends AccountForm {
  private readonly api = inject(AccountApiService);
  readonly current = new Field('current-password', 'Enter your current password.', '');
  readonly next = new Field('new-password', 'Enter a new password.', 'Use at least 8 characters.');

  constructor() {
    super();
    this.watch(this.current, this.next);
  }

  protected send(): void {
    this.change(
      this.api.changePassword(this.current.control.value, this.next.control.value),
      'Password changed. Sign in again.',
      () => 'current-password',
    );
  }
}
