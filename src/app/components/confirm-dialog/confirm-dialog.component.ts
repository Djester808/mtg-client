import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';

let nextId = 0;

/**
 * Asks one yes/no question before a destructive action that cannot be taken back, as a
 * role="alertdialog" with the confirm button painted as destructive.
 *
 * Cancel is the first control, so it takes focus when the dialog opens: Enter or Space on
 * arrival never runs the destructive action. Escape and a tap on the backdrop cancel.
 * Focus goes back to the control that was focused when the dialog opened.
 *
 * Re-parented to <body> for the same stacking-context reason as the collection picker.
 */
@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [CommonModule, DialogFocusDirective],
  templateUrl: './confirm-dialog.component.html',
  styleUrls: ['./confirm-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  hostDirectives: [ToBodyDirective],
})
export class ConfirmDialogComponent {
  @Input({ required: true }) heading = '';
  /** The thing the action applies to, shown on its own line (a collection name). */
  @Input() subject: string | null = null;
  /** What will happen, in a sentence or two. */
  @Input() message = '';
  @Input() confirmLabel = 'Delete';

  @Output() confirmed = new EventEmitter<void>();
  @Output() cancelled = new EventEmitter<void>();

  readonly headingId = `confirm-dialog-heading-${++nextId}`;
  readonly descriptionId = `confirm-dialog-description-${nextId}`;

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.cancelled.emit();
  }
}
