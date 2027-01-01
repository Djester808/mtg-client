import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
  inject,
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
import { describeRefusal } from '../../utils/http-error.utils';
import { SignInOffer } from '../../services/sign-in-offer.service';
import { OwnerDraftsService } from '../../services/owner-drafts.service';

interface ReportDraft {
  reason: ReportReason | null;
  note: string;
}

const isDraft = (value: unknown): value is ReportDraft => {
  const draft = value as Partial<ReportDraft> | null;
  return (
    typeof draft?.note === 'string' &&
    (draft.reason === null || REPORT_REASONS.some((r) => r.value === draft.reason))
  );
};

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
export class ReportDialogComponent implements OnInit, OnDestroy {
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

  /**
   * A short or zoomed screen scrolls the body: the reason must be on it when it lands, and so
   * must the button that still has focus, under it. The reason goes last, so it wins where
   * both do not fit. Again when the body changes height: a lost connection puts the offline
   * line up after the reason has landed, and the window shrinks to start below it. Then only
   * for a reason that was still in view, and never under a person who is typing the note.
   */
  @ViewChild('failure') set failure(line: ElementRef<HTMLElement> | undefined) {
    this.unwatch();
    const reason = line?.nativeElement;
    const body = reason?.parentElement;
    if (!reason || !body) return;
    const inView = () => {
      const view = body.getBoundingClientRect();
      const box = reason.getBoundingClientRect();
      return box.bottom > view.top && box.top < view.bottom;
    };
    let arriving = true;
    // Kept from the last scroll: once the body has shrunk it is too late to ask.
    let seen = false;
    const look = () => (seen = inView());
    // Reports the size once as it starts watching, which is the reveal for the reason itself.
    const size = new ResizeObserver(() => {
      if (arriving || (seen && !body.ownerDocument.activeElement?.matches('textarea'))) {
        reason.nextElementSibling?.scrollIntoView({ block: 'nearest' });
        reason.scrollIntoView({ block: 'nearest' });
      }
      arriving = false;
      look();
    });
    size.observe(body);
    body.addEventListener('scroll', look, { passive: true });
    this.unwatch = () => {
      size.disconnect();
      body.removeEventListener('scroll', look);
    };
  }

  private unwatch: () => void = () => undefined;

  private readonly offer = inject(SignInOffer);

  constructor(
    private api: SafetyApiService,
    private cdr: ChangeDetectorRef,
  ) {}

  get noun(): string {
    return KIND_NOUN[this.kind];
  }

  /** What this account typed and has not sent, as a comment's draft is kept (MtgEngine#1189). */
  private readonly drafts = inject(OwnerDraftsService);

  private get draftId(): string {
    return this.kind + '.' + this.targetId;
  }

  ngOnInit(): void {
    const draft = this.drafts.read('report', this.draftId, isDraft);
    if (draft) ({ reason: this.reason, note: this.note } = draft);
  }

  keep(): void {
    this.drafts.write('report', this.draftId, { reason: this.reason, note: this.note });
  }

  ngOnDestroy(): void {
    this.unwatch();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (!this.sending) this.cancelled.emit();
  }

  /**
   * While sending the form is frozen but not `disabled`: a disabled control drops focus to the
   * page, and the reader would not be where they were when the failure arrives.
   */
  hold(event: Event): void {
    if (this.sending) event.preventDefault();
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
          this.drafts.remove('report', this.draftId);
          this.sent.emit();
        },
        error: (err: HttpErrorResponse) => {
          this.sending = false;
          this.cdr.markForCheck();
          // A deck or comment is reported from the deck's page, which takes the Sign in button.
          const refused =
            this.kind !== 'Profile' &&
            this.offer.take(
              err,
              'The report did not send',
              `Sign in to report this ${this.kind === 'Post' ? 'deck' : 'comment'}`,
              this.kind === 'Comment' ? this.targetId : undefined,
            );
          if (refused) return this.cancelled.emit();
          this.error = describeRefusal(err, 'The report did not send.');
        },
      });
  }
}
