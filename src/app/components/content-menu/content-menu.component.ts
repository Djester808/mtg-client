import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnDestroy,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { DOCUMENT, NgIf } from '@angular/common';
import { Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MenuKeysDirective } from '../../shared/menu-keys.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { ReportDialogComponent } from '../report-dialog/report-dialog.component';
import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component';
import { SafetyApiService } from '../../services/safety-api.service';
import { ERROR_TOAST_MS, ToastService } from '../../services/toast.service';
import { ContentKind } from '../../models/safety.models';
import { safeAreaBox } from '../../shared/shell-metrics';
import { placeMenu } from '../../shared/menu-placement';
import { describeRefusal } from '../../utils/http-error.utils';
import { SignInOffer } from '../../services/sign-in-offer.service';

let nextId = 0;

/** Space between the trigger and the menu, and the menu and the screen edge. */
const MENU_GAP = 4;
/** The menu's width at 100% text; narrower only when the screen leaves less room. */
const MENU_WIDTH = 200;

const NOUN: Record<ContentKind, string> = { Post: 'deck', Comment: 'comment', Profile: 'profile' };

/**
 * The "⋯" menu a signed-in member opens on someone else's deck post, comment or profile:
 * Report, Hide (posts and comments) and Block / Unblock the author (MtgEngine#139). On the
 * member's own deck post (`own`) it holds Edit deck, when given the `deckId`, then Delete post
 * (MtgEngine#717, MtgEngine#733).
 *
 * It runs the whole action itself — the report dialog, the block confirmation, the request,
 * the toast — and tells the host only what changed, so the three hosts cannot drift apart.
 * `removed` means this item is gone for the member (hidden, reported, or its author blocked);
 * `blockedChange` carries the new block state. Delete is the exception: `deleteRequested`
 * hands it to the host, which asks first and deletes.
 */
@Component({
  selector: 'app-content-menu',
  standalone: true,
  imports: [
    NgIf,
    MenuKeysDirective,
    ToBodyDirective,
    ReportDialogComponent,
    ConfirmDialogComponent,
  ],
  templateUrl: './content-menu.component.html',
  styleUrls: ['./content-menu.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ContentMenuComponent implements OnDestroy {
  @Input({ required: true }) kind: ContentKind = 'Post';
  /** The post or comment id. Unused for a profile, whose target is the author. */
  @Input() targetId = '';
  @Input({ required: true }) author = '';
  /** Profile only: whether the member already blocks this player. */
  @Input() blocked = false;
  /**
   * Post only: the post is the member's own. The menu offers Delete post, and the host asks
   * and deletes. A member's own comment keeps its inline Edit and Delete: its row has the room,
   * and a menu would add a click to both (MtgEngine#733).
   */
  @Input() own = false;
  /**
   * Post only: the deck the post shares. On the member's own post it adds Edit deck, which
   * opens the deck in the deck builder; ignored unless `own`, because the author of a post is
   * the owner of its deck (MtgEngine#733).
   */
  @Input() deckId: string | null = null;

  @Output() readonly removed = new EventEmitter<void>();
  @Output() readonly blockedChange = new EventEmitter<boolean>();
  @Output() readonly deleteRequested = new EventEmitter<void>();

  @ViewChild('trigger') private trigger?: ElementRef<HTMLButtonElement>;
  @ViewChild('menu') private menu?: ElementRef<HTMLElement>;

  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly offer = inject(SignInOffer);

  readonly menuId = `content-menu-${++nextId}`;
  open = false;
  /** Viewport position of the open menu; one of top / bottom is set. */
  top: number | null = null;
  bottom: number | null = null;
  left = 0;
  width = MENU_WIDTH;
  maxHeight = 0;
  /** Which of the trigger's edges the menu lines up with. */
  align: 'start' | 'end' = 'end';
  dialog: 'report' | 'block' | null = null;
  /** The report dialog is a step off the block question, which comes back after it. */
  private reportingFirst = false;
  /** Back on the block question without a report: focus returns to the link that left it. */
  steppedBack = false;
  /** A report was sent from the block question; the comment leaves when the question is answered. */
  private reportedFirst = false;
  busy = false;
  /** The toast that reported the last failed request. */
  private failure?: number;

  constructor(
    private host: ElementRef<HTMLElement>,
    private api: SafetyApiService,
    private toast: ToastService,
    private cdr: ChangeDetectorRef,
  ) {}

  get noun(): string {
    return NOUN[this.kind];
  }

  /** What the trigger's accessible name says the menu acts on. */
  get subject(): string {
    if (this.own) return `your ${this.noun}`;
    return this.kind === 'Profile' ? `${this.author}'s profile` : `${this.noun} by ${this.author}`;
  }

  /** The deck Edit deck opens, on the member's own post only. */
  get editDeck(): string | null {
    return this.own ? this.deckId : null;
  }

  /** How many rows the open menu holds, for placing it before it is drawn. */
  private get itemCount(): number {
    if (this.own) return this.editDeck ? 2 : 1;
    return this.kind === 'Profile' ? 2 : 3;
  }

  get reportTarget(): string {
    return this.kind === 'Profile' ? this.author : this.targetId;
  }

  /** Only a comment can be reported from the block question, and only once. */
  get canReportFirst(): boolean {
    return this.kind === 'Comment' && !this.reportedFirst;
  }

  /**
   * While a block stands, the API answers 404 to a report of the player's comments on the
   * member's decks (MtgEngine#994), so the block question says to report first, until a report
   * is sent.
   */
  get reportAdvice(): string | null {
    if (this.reportedFirst) return null;
    const which = this.kind === 'Comment' ? 'this comment' : 'a comment of theirs';
    return `Report ${which} first if a moderator should see it. You can't once they're blocked.`;
  }

  /**
   * While a request is in flight the trigger is `aria-disabled`, not `disabled`: a disabled
   * button cannot hold focus, and the menu has just handed focus back to it.
   */
  toggle(): void {
    if (this.busy) return;
    if (this.open) return this.close(false);
    this.place();
    this.open = true;
    // A scroll moves the trigger, so the fixed menu follows it.
    this.document.addEventListener('scroll', this.onScroll, true);
  }

  close(returnFocus = true): void {
    this.open = false;
    this.document.removeEventListener('scroll', this.onScroll, true);
    if (returnFocus) this.trigger?.nativeElement.focus();
    this.cdr.markForCheck();
  }

  ngOnDestroy(): void {
    this.document.removeEventListener('scroll', this.onScroll, true);
  }

  @HostListener('document:click', ['$event'])
  outside(event: Event): void {
    const target = event.target as Node;
    if (
      this.open &&
      !this.host.nativeElement.contains(target) &&
      !this.menu?.nativeElement.contains(target)
    )
      this.close(false);
  }

  @HostListener('window:resize')
  onResize(): void {
    this.onScroll();
  }

  private readonly onScroll = (): void => {
    if (!this.open) return;
    this.place();
    this.cdr.markForCheck();
  };

  /**
   * The menu is re-parented to <body> (the post header and the deck toolbar each open a
   * stacking context it would otherwise paint under), so it is placed in viewport
   * coordinates through the shared `placeMenu()`, inside the safe area. It hangs off the
   * trigger's edge nearest the screen's middle: right edges aligned for a trigger on the right
   * half, left edges for one on the left half, so it always opens towards the room. It opens
   * under the trigger, or above it, pinned by its bottom edge, when there is no room beneath.
   */
  private place(): void {
    const rect = this.trigger?.nativeElement.getBoundingClientRect();
    if (!rect) return;
    const safe = safeAreaBox(this.document);
    this.align = rect.left + rect.width / 2 >= (safe.left + safe.right) / 2 ? 'end' : 'start';
    // Each item is a 44px row; the panel adds a 1px border top and bottom.
    const height = this.itemCount * 44 + 2;
    // The width grows with the reader's text size (the root font size follows it), so "Delete
    // post" or "Report deck" stays on one line at 200% text wherever the screen has the room
    // (MtgEngine#717).
    const rem = parseFloat(getComputedStyle(this.document.documentElement).fontSize);
    const want = (MENU_WIDTH * rem) / 16;
    const at = placeMenu(rect, { width: want, height }, safe, {
      align: this.align,
      gap: MENU_GAP,
      edge: MENU_GAP,
    });
    this.left = at.left;
    this.width = Math.min(want, at.maxWidth);
    // Upward, the bottom edge is pinned, so a long name that wraps grows the menu up, away
    // from the trigger, instead of down over it, as far as the top of the safe area.
    if (at.bottom === null) {
      this.top = at.top;
      this.bottom = null;
      this.maxHeight = at.maxHeight;
    } else {
      this.top = null;
      this.bottom = this.document.documentElement.clientHeight - at.bottom;
      this.maxHeight = at.bottom - (safe.top + MENU_GAP);
    }
  }

  /** The corner the open animation grows from: the one touching the trigger. */
  get origin(): string {
    return `${this.top === null ? 'bottom' : 'top'} ${this.align === 'end' ? 'right' : 'left'}`;
  }

  /** Leaves the post for the deck builder, so focus does not go back to the trigger. */
  openDeck(deckId: string): void {
    this.close(false);
    void this.router.navigate(['/deck', deckId]);
  }

  requestDelete(): void {
    this.close();
    this.deleteRequested.emit();
  }

  startReport(): void {
    this.close();
    this.dialog = 'report';
  }

  /** Each dialog is opened from the trigger, so that it is where focus goes back to. */
  reportFirst(): void {
    this.trigger?.nativeElement.focus();
    this.reportingFirst = true;
    this.dialog = 'report';
  }

  reported(): void {
    this.toast.show('Report sent. Thanks for flagging it.', 'success');
    if (this.reportingFirst) {
      // The comment stays until the block question is answered: this menu holds the question.
      this.reportedFirst = true;
      this.backToBlock(false);
    } else {
      this.dialog = null;
      if (this.kind !== 'Profile') this.removed.emit();
    }
    this.cdr.markForCheck();
  }

  private backToBlock(toLink: boolean): void {
    this.trigger?.nativeElement.focus();
    this.reportingFirst = false;
    this.steppedBack = toLink;
    this.dialog = 'block';
  }

  hide(): void {
    if (this.kind === 'Profile' || this.busy) return;
    // The trigger takes focus, so a failure finds the reader where they were.
    this.close();
    const noun = this.noun;
    this.run(
      this.api.hide(this.kind, this.targetId),
      () => {
        this.toast.show(`Hidden. Account & security can bring the ${noun} back.`, 'success');
        this.removed.emit();
      },
      this.offered(`The ${noun} was not hidden`, `Sign in to hide this ${noun}`),
    );
  }

  /** An action an ended session refused, whose Sign in the page shows. */
  private offered(heading: string, words: string) {
    const at = this.kind === 'Comment' ? this.targetId : undefined;
    return (err: HttpErrorResponse) => this.offer.take(err, heading, words, at);
  }

  startBlock(): void {
    this.close();
    // What was reported stays reported: after a failed Block the question opens again.
    this.steppedBack = false;
    this.dialog = 'block';
  }

  block(): void {
    this.trigger?.nativeElement.focus();
    this.dialog = null;
    this.run(
      this.api.block(this.author),
      () => {
        this.toast.show(`You blocked ${this.author}.`, 'success');
        this.blockedChange.emit(true);
        if (this.kind !== 'Profile') this.removed.emit();
      },
      this.offered('The player was not blocked', 'Sign in to block this player'),
    );
  }

  unblock(): void {
    this.close();
    this.run(
      this.api.unblock(this.author),
      () => {
        this.toast.show(`You unblocked ${this.author}.`, 'success');
        this.blockedChange.emit(false);
      },
      this.offered('The player was not unblocked', 'Sign in to unblock this player'),
    );
  }

  cancelDialog(): void {
    if (this.reportingFirst) {
      this.backToBlock(true);
    } else {
      // A comment reported from the block question is gone for the member either way.
      if (this.dialog === 'block' && this.reportedFirst) this.removed.emit();
      this.dialog = null;
      this.trigger?.nativeElement.focus();
    }
    this.cdr.markForCheck();
  }

  private run(
    request: ReturnType<SafetyApiService['block']>,
    done: () => void,
    refused: (err: HttpErrorResponse) => boolean = () => false,
  ): void {
    this.busy = true;
    // The last try's reason is no longer true while this one runs.
    if (this.failure !== undefined) this.toast.dismiss(this.failure);
    this.cdr.markForCheck();
    request.subscribe({
      next: () => {
        this.busy = false;
        done();
        this.cdr.markForCheck();
      },
      error: (err: HttpErrorResponse) => {
        this.busy = false;
        this.cdr.markForCheck();
        if (refused(err)) return;
        const reason = describeRefusal(err, 'That did not go through.');
        this.failure = this.toast.show(reason, 'error', ERROR_TOAST_MS);
      },
    });
  }
}
