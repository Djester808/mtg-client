import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnDestroy,
  OnInit,
  Output,
  inject,
} from '@angular/core';
import { BackEntry } from '../../shared/back-entry';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { ToBodyDirective } from '../../shared/to-body.directive';

let nextId = 0;

/**
 * The one window of the five account forms (MtgEngine#1200): a title with Close, a real
 * `<form>` with the projected fields, one line for what no field is to blame for, then Cancel
 * and the one button that sends. Escape, X, Cancel, a press outside and the system Back close
 * it, but not while it is sending: the answer must reach the person who asked.
 */
@Component({
  selector: 'app-account-dialog',
  standalone: true,
  imports: [DialogFocusDirective, NeedsConnectionDirective],
  hostDirectives: [ToBodyDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-dialog.component.html',
  styleUrls: ['./account-dialog.component.scss'],
})
export class AccountDialogComponent implements OnInit, OnDestroy {
  @Input({ required: true }) heading = '';
  @Input({ required: true }) submitLabel = '';
  /**
   * The id of the projected lead. Focus goes straight to a field, so the window has to be
   * described by its warning, or a screen reader is never given it.
   */
  @Input({ required: true }) leadId = '';
  /** `danger` paints the button red: it cannot be taken back. */
  @Input() tone: 'primary' | 'danger' = 'primary';
  @Input() busy = false;
  /** What failed and belongs to no one field, said over the buttons. */
  @Input() message = '';
  @Output() readonly submitted = new EventEmitter<void>();
  @Output() readonly closed = new EventEmitter<void>();

  readonly headingId = `account-dialog-title-${++nextId}`;
  readonly offline = inject(OfflineNoticeService).offline;
  private readonly entry = new BackEntry('accountDialog');

  ngOnInit(): void {
    this.entry.push();
  }

  ngOnDestroy(): void {
    this.entry.release();
  }

  close(): void {
    if (!this.busy) this.closed.emit();
  }

  send(event: Event): void {
    event.preventDefault();
    this.submitted.emit();
  }

  @HostListener('window:popstate')
  onBack(): void {
    if (this.entry.held) return;
    if (this.busy) this.entry.push();
    else this.closed.emit();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.close();
  }
}
