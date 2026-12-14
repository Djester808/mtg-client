import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  HostListener,
  Input,
  Output,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { SafetyApiService } from '../../services/safety-api.service';
import {
  ContentKind,
  REPORT_NOTE_MAX,
  REPORT_REASONS,
  ReportReason,
} from '../../models/safety.models';

let nextId = 0;

const KIND_NOUN: Record<ContentKind, string> = {
  Post: 'deck post',
  Comment: 'comment',
  Profile: 'profile',
};

/**
 * Sends one report to the moderators: a reason, and an optional note. The dialog owns the
 * request so it can show its own sending and error states; `sent` fires once the server has
 * the report. Escape, Cancel and a tap on the backdrop close it without sending.
 */
@Component({
  selector: 'app-report-dialog',
  standalone: true,
  imports: [NgFor, NgIf, FormsModule, DialogFocusDirective],
  templateUrl: './report-dialog.component.html',
  styleUrls: ['./report-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  hostDirectives: [ToBodyDirective],
})
export class ReportDialogComponent {
  @Input({ required: true }) kind: ContentKind = 'Post';
  /** The post id, comment id, or (for a profile) the username. */
  @Input({ required: true }) targetId = '';
  /** Whose content this is, shown so the member can check they picked the right thing. */
  @Input() subject = '';

  @Output() readonly sent = new EventEmitter<void>();
  @Output() readonly cancelled = new EventEmitter<void>();

  readonly reasons = REPORT_REASONS;
  readonly noteMax = REPORT_NOTE_MAX;
  readonly headingId = `report-dialog-heading-${++nextId}`;
  readonly noteId = `report-dialog-note-${nextId}`;
  readonly radioName = `report-reason-${nextId}`;

  reason: ReportReason | null = null;
  note = '';
  sending = false;
  error: string | null = null;

  constructor(
    private api: SafetyApiService,
    private cdr: ChangeDetectorRef,
  ) {}

  get noun(): string {
    return KIND_NOUN[this.kind];
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (!this.sending) this.cancelled.emit();
  }

  send(): void {
    if (!this.reason || this.sending) return;
    this.sending = true;
    this.error = null;
    const note = this.note.trim();
    this.api
      .report({ kind: this.kind, targetId: this.targetId, reason: this.reason, note: note || null })
      .subscribe({
        next: () => {
          this.sending = false;
          this.cdr.markForCheck();
          this.sent.emit();
        },
        error: (err: HttpErrorResponse) => {
          this.sending = false;
          this.error = reportError(err);
          this.cdr.markForCheck();
        },
      });
  }
}

/** The sentence a failed report shows: the server's own reason when it gave one. */
export function reportError(err: HttpErrorResponse): string {
  const detail = (err.error as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string' && err.status >= 400 && err.status < 500) return detail;
  return 'The report did not send. Check your connection and try again.';
}
