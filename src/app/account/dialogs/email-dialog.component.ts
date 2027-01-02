import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { FieldNoteComponent } from '../../components/field-note/field-note.component';
import { AccountApiService } from '../../services/account-api.service';
import { AccountDialogComponent } from './account-dialog.component';
import { AccountForm, Field } from './account-form';

const RULE = 'Enter a full email address, like you@example.com.';

@Component({
  selector: 'app-email-dialog',
  standalone: true,
  imports: [AccountDialogComponent, FieldNoteComponent, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './email-dialog.component.html',
  styleUrls: ['./account-fields.scss'],
})
export class EmailDialogComponent extends AccountForm {
  private readonly api = inject(AccountApiService);
  readonly email = new Field('new-email', 'Enter a new email address.', RULE);
  readonly password = new Field('email-password', 'Enter your current password.', '');

  constructor() {
    super();
    this.watch(this.email, this.password);
  }

  protected send(): void {
    this.change(
      this.api.changeEmail(this.password.control.value, this.email.control.value),
      'Email changed. Sign in and verify your new address.',
      (reason) => (/password/i.test(reason) ? 'email-password' : 'new-email'),
    );
  }
}
