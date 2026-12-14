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
import { MenuKeysDirective } from '../../shared/menu-keys.directive';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { ReportDialogComponent } from '../report-dialog/report-dialog.component';
import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component';
import { SafetyApiService } from '../../services/safety-api.service';
import { ToastService } from '../../services/toast.service';
import { ContentKind } from '../../models/safety.models';
import { safeAreaBox } from '../../shared/shell-metrics';

let nextId = 0;

/** Space between the trigger and the menu, and the menu and the screen edge. */
const MENU_GAP = 4;
/** Height three 44px items need, plus the gap: below this the menu opens upward. */
const MENU_ROOM = 3 * 44 + 2 * MENU_GAP + 2;
/** The menu's width range; narrower than the minimum only when the screen leaves less room. */
const MENU_MIN_WIDTH = 200;
const MENU_MAX_WIDTH = 280;

const NOUN: Record<ContentKind, string> = { Post: 'deck', Comment: 'comment', Profile: 'profile' };

/**
 * The "⋯" menu a signed-in member opens on someone else's deck post, comment or profile:
 * Report, Hide (posts and comments) and Block / Unblock the author (MtgEngine#139).
 *
 * It runs the whole action itself — the report dialog, the block confirmation, the request,
 * the toast — and tells the host only what changed, so the three hosts cannot drift apart.
 * `removed` means this item is gone for the member (hidden, reported, or its author blocked);
 * `blockedChange` carries the new block state.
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

  @Output() readonly removed = new EventEmitter<void>();
  @Output() readonly blockedChange = new EventEmitter<boolean>();

  @ViewChild('trigger') private trigger?: ElementRef<HTMLButtonElement>;
  @ViewChild('menu') private menu?: ElementRef<HTMLElement>;

  private readonly document = inject(DOCUMENT);

  readonly menuId = `content-menu-${++nextId}`;
  open = false;
  /** Viewport position of the open menu; one of top / bottom and one of left / right is set. */
  top: number | null = null;
  bottom: number | null = null;
  left: number | null = null;
  right: number | null = null;
  minWidth = MENU_MIN_WIDTH;
  maxWidth = MENU_MAX_WIDTH;
  dialog: 'report' | 'block' | null = null;
  busy = false;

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
    return this.kind === 'Profile' ? `${this.author}'s profile` : `${this.noun} by ${this.author}`;
  }

  get reportTarget(): string {
    return this.kind === 'Profile' ? this.author : this.targetId;
  }

  toggle(): void {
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
   * coordinates, inside the safe area. It hangs off the trigger's edge nearest the screen's
   * middle: right edges aligned for a trigger on the right half, left edges for one on the
   * left half, so it always opens towards the room. It opens under the trigger, or above it
   * when the trigger sits too low for the menu to fit beneath.
   */
  private place(): void {
    const rect = this.trigger?.nativeElement.getBoundingClientRect();
    if (!rect) return;
    const view = this.document.documentElement;
    const safe = safeAreaBox(this.document);

    let room: number;
    if (rect.left + rect.width / 2 >= (safe.left + safe.right) / 2) {
      const edge = Math.min(rect.right, safe.right - MENU_GAP);
      this.right = view.clientWidth - edge;
      this.left = null;
      room = edge - (safe.left + MENU_GAP);
    } else {
      this.left = Math.max(rect.left, safe.left + MENU_GAP);
      this.right = null;
      room = safe.right - MENU_GAP - this.left;
    }
    // Never wider than the room on the side it opens towards, so no edge reaches the glass.
    this.maxWidth = Math.min(MENU_MAX_WIDTH, room);
    this.minWidth = Math.min(MENU_MIN_WIDTH, this.maxWidth);

    const roomBelow = safe.bottom - rect.bottom;
    const roomAbove = rect.top - safe.top;
    if (roomBelow >= MENU_ROOM || roomBelow >= roomAbove) {
      this.top = rect.bottom + MENU_GAP;
      this.bottom = null;
    } else {
      this.top = null;
      this.bottom = view.clientHeight - rect.top + MENU_GAP;
    }
  }

  /** The corner the open animation grows from: the one touching the trigger. */
  get origin(): string {
    return `${this.top === null ? 'bottom' : 'top'} ${this.left === null ? 'right' : 'left'}`;
  }

  startReport(): void {
    this.close();
    this.dialog = 'report';
  }

  reported(): void {
    this.dialog = null;
    this.toast.show('Report sent. Thanks for flagging it.', 'success');
    if (this.kind !== 'Profile') this.removed.emit();
    this.cdr.markForCheck();
  }

  hide(): void {
    if (this.kind === 'Profile' || this.busy) return;
    this.close(false);
    this.run(this.api.hide(this.kind, this.targetId), () => {
      this.toast.show(`Hidden. Account & security can bring the ${this.noun} back.`, 'success');
      this.removed.emit();
    });
  }

  startBlock(): void {
    this.close();
    this.dialog = 'block';
  }

  block(): void {
    this.dialog = null;
    this.run(this.api.block(this.author), () => {
      this.toast.show(`You blocked ${this.author}.`, 'success');
      this.blockedChange.emit(true);
      if (this.kind !== 'Profile') this.removed.emit();
    });
  }

  unblock(): void {
    this.close();
    this.run(this.api.unblock(this.author), () => {
      this.toast.show(`You unblocked ${this.author}.`, 'success');
      this.blockedChange.emit(false);
    });
  }

  cancelDialog(): void {
    this.dialog = null;
    this.trigger?.nativeElement.focus();
    this.cdr.markForCheck();
  }

  private run(request: ReturnType<SafetyApiService['block']>, done: () => void): void {
    this.busy = true;
    this.cdr.markForCheck();
    request.subscribe({
      next: () => {
        this.busy = false;
        done();
        this.cdr.markForCheck();
      },
      error: () => {
        this.busy = false;
        this.toast.error('That did not go through. Check your connection and try again.');
        this.cdr.markForCheck();
      },
    });
  }
}
