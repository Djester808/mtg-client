import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  Output,
  inject,
} from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { ScrollEdgesDirective } from '../../directives/scroll-edges.directive';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';

let nextId = 0;

/** How long after Confirm the second click of a double-click is dropped: a typical double-click interval. */
const FOLLOW_UP_CLICK_MS = 600;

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
  imports: [CommonModule, DialogFocusDirective, ScrollEdgesDirective],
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
  /**
   * How the confirm button is painted: `danger` (red) for an action that cannot be taken back,
   * `primary` (the accent) for a question that only changes something, such as a layout reset.
   */
  @Input() confirmTone: 'danger' | 'primary' = 'danger';
  /**
   * A third answer, painted destructive, between Cancel and the confirm button: "Discard"
   * beside "Save". Leave it null for the plain yes/no.
   */
  @Input() discardLabel: string | null = null;
  /** Asked from inside another sheet that sits above the page's dialogs (the location manager). */
  @Input() raised = false;
  /** A second paragraph, for advice that would be lost inside the message. */
  @Input() note: string | null = null;
  /**
   * A quiet text button under the message for something to do before answering ("Report this
   * comment first"). Cancel still takes focus, unless `linkFocus` says the reader is coming
   * back from where the link took them.
   */
  @Input() linkLabel: string | null = null;
  @Input() linkFocus = false;

  @Output() linkFollowed = new EventEmitter<void>();
  @Output() confirmed = new EventEmitter<void>();
  @Output() discarded = new EventEmitter<void>();
  @Output() cancelled = new EventEmitter<void>();

  readonly headingId = `confirm-dialog-heading-${++nextId}`;
  readonly descriptionId = `confirm-dialog-description-${nextId}`;

  private readonly document = inject(DOCUMENT);

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.cancelled.emit();
  }

  /**
   * Confirms, then drops the second click of a double-click for a moment. The dialog closes on
   * the first click, so the second one would otherwise land on whatever lay underneath it, such
   * as a collection tile, and open it (MtgEngine#27). A capture listener on the document stops
   * the click before any element sees it. A fresh click (`detail` 1) passes and ends the guard,
   * because the double-click is over.
   */
  confirm(): void {
    const doc = this.document;
    const disarm = (): void => {
      clearTimeout(timer);
      doc.removeEventListener('click', swallow, true);
    };
    const swallow = (event: MouseEvent): void => {
      if (event.detail < 2) {
        disarm();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    doc.addEventListener('click', swallow, true);
    const timer = setTimeout(disarm, FOLLOW_UP_CLICK_MS);
    this.confirmed.emit();
  }
}
