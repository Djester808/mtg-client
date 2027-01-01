import { ChangeDetectionStrategy, Component, Input, OnInit, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { FieldNoteComponent } from '../../components/field-note/field-note.component';
import { AccountApiService } from '../../services/account-api.service';
import { AccountDialogComponent } from './account-dialog.component';
import { AccountForm, Field } from './account-form';

@Component({
  selector: 'app-delete-dialog',
  standalone: true,
  imports: [AccountDialogComponent, FieldNoteComponent, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './delete-dialog.component.html',
  styleUrls: ['./account-fields.scss'],
})
export class DeleteDialogComponent extends AccountForm implements OnInit {
  @Input({ required: true }) username = '';

  private readonly api = inject(AccountApiService);
  readonly password = new Field('delete-password', 'Enter your current password.', '');
  confirmation!: Field;

  ngOnInit(): void {
    // Character for character: a name may hold `+` or brackets, so it is never a pattern.
    this.confirmation = new Field(
      'delete-confirmation',
      `Type ${this.username} to confirm.`,
      `Type ${this.username} exactly, capitals included.`,
      (value) => value === this.username,
    );
    this.watch(this.password, this.confirmation);
  }

  protected send(): void {
    this.change(
      this.api.delete(this.password.control.value),
      'Your account was deleted.',
      () => 'delete-password',
    );
  }
}
