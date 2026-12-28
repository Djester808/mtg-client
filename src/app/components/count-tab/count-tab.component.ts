import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostBinding,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  inject,
} from '@angular/core';
import {
  CARD_FINISHES,
  FinishCounts,
  FinishInfo,
  finishMarks,
  finishQuantity,
  finishSplit,
  finishSplitParts,
  finishTotal,
} from '../../models/card-finishes';

/** How long a finger holds the tab before it shows the split (MtgEngine#635). */
const LONG_PRESS_MS = 500;

/** A collection row's id; a summed row (a deck's copies of one card) has none. */
const rowId = (row: FinishCounts): unknown => (row as { id?: unknown }).id;

/**
 * How many copies of a card are owned, in one tab: the total, then a glyph per owned finish
 * that has one (two at most, then `+N`). Its accessible name, and the tip that shows when a
 * pointer rests on it, on the tile's keyboard focus and on a long press, is the exact split, "2 regular · 1 foil
 * · 2 etched". On a tile it sits on the card's top-left corner, half off the card; `compact`
 * draws it inline, beside a title or in a row. No copies, no tab. (MtgEngine#635)
 */
@Component({
  selector: 'app-count-tab',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './count-tab.component.html',
  styleUrls: ['./count-tab.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CountTabComponent implements OnInit, OnChanges, OnDestroy {
  @Input({ required: true }) row!: FinishCounts;
  @Input() @HostBinding('class.compact') compact = false;
  /** Where the copies are, read after the split ("in deck"). Owned copies need none. */
  @Input() where = '';

  private cdr = inject(ChangeDetectorRef);
  private host: ElementRef<HTMLElement> = inject(ElementRef);

  total = 0;
  split = '';
  /** The split's "N finish" parts: the tip keeps each on one line (MtgEngine#728). */
  // mutation-gate equivalent `["Stryker was here"]`: row is required, so ngOnChanges sets parts before the first render
  parts: string[] = [];
  marks: { shown: FinishInfo[]; more: number } = { shown: [], more: 0 };
  /** Counts the changes the tab has shown, so each one restarts its bump. */
  private bumps = 0;
  @HostBinding('class.is-pressed') pressed = false;
  private pressTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    // The tip shows on the tile's hover or focus as well as the tab's own.
    const tile = this.host.nativeElement.parentElement!;
    tile.addEventListener('pointerenter', this.keepTipOnScreen);
    tile.addEventListener('focusin', this.keepTipOnScreen);
    // A tile can outlive its tab: on Add Cards the last copy removed takes the tab away.
    this.leaveTile = () => {
      tile.removeEventListener('pointerenter', this.keepTipOnScreen);
      tile.removeEventListener('focusin', this.keepTipOnScreen);
    };
  }

  private leaveTile!: () => void;

  /**
   * A tip can be wider than its tile (large text, a small zoom). In the grid's last column it
   * would then leave the screen, so it moves back by as much as it runs past the room there is:
   * the page's width, less what an ancestor outside the tile clips.
   */
  private keepTipOnScreen = (): void => {
    const host = this.host.nativeElement;
    const tip = host.querySelector('.count-tab-tip');
    if (!tip) return;
    host.style.removeProperty('--count-tab-tip-back');
    let right = document.documentElement.clientWidth;
    for (let e = host.parentElement!.parentElement; e; e = e.parentElement) {
      if (getComputedStyle(e).overflowX !== 'visible')
        right = Math.min(right, e.getBoundingClientRect().right);
    }
    const over = Math.max(0, tip.getBoundingClientRect().right - right);
    host.style.setProperty('--count-tab-tip-back', `${-over}px`);
  };

  ngOnChanges(): void {
    const before = this.total;
    this.total = finishTotal(this.row);
    this.split = finishSplit(this.row);
    this.parts = finishSplitParts(this.row);
    this.marks = finishMarks(CARD_FINISHES.filter((f) => finishQuantity(this.row, f.value) > 0));
    // A tab that appears (first render, a page of tiles, a first copy) stays still, and so
    // does one a recycled cell hands to another card: only a count that was showing and
    // changes, on the same row, moves it.
    const id = rowId(this.row);
    if (before > 0 && this.total !== before && id === this.shownId) this.bumps++;
    this.shownId = id;
  }

  /** The id of the row the tab last showed, when its rows carry one. */
  private shownId: unknown;

  @HostBinding('hidden') get hidden(): boolean {
    return this.total === 0;
  }

  @HostBinding('attr.role') get role(): string | null {
    return this.total ? 'img' : null;
  }

  @HostBinding('attr.aria-label') get label(): string | null {
    return this.total ? [this.split, this.where].filter(Boolean).join(' ') : null;
  }

  // Two keyframes with one shape: swapping between them restarts the bump on every change.
  @HostBinding('class.is-bump-a') get bumpA(): boolean {
    return this.bumps % 2 === 1;
  }

  @HostBinding('class.is-bump-b') get bumpB(): boolean {
    return this.bumps > 0 && this.bumps % 2 === 0;
  }

  /** The tab is not a way into the card: a tap or click on it opens nothing. */
  @HostListener('click', ['$event']) onClick(e: Event): void {
    e.stopPropagation();
  }

  @HostListener('pointerdown', ['$event']) onPress(e: PointerEvent): void {
    if (e.pointerType !== 'touch') return;
    this.clearPress();
    this.pressTimer = setTimeout(() => {
      this.keepTipOnScreen();
      this.pressed = true;
      this.cdr.markForCheck();
    }, LONG_PRESS_MS);
  }

  @HostListener('pointerup')
  @HostListener('pointercancel')
  @HostListener('pointerleave')
  onRelease(): void {
    this.clearPress();
    if (!this.pressed) return;
    this.pressed = false;
    this.cdr.markForCheck();
  }

  /** A held finger raises the context menu too; while the split shows, it does not. */
  @HostListener('contextmenu', ['$event']) onMenu(e: Event): void {
    if (this.pressed) e.preventDefault();
  }

  /**
   * Escape puts a showing tip away without moving the pointer or focus (WCAG 1.4.13). It
   * stays away until the pointer leaves the tab's tile, or focus leaves it, and comes back.
   */
  @HostBinding('class.is-dismissed') dismissed = false;

  @HostListener('document:keydown.escape') onEscape(): void {
    const tip = this.host.nativeElement.querySelector('.count-tab-tip');
    if (this.dismissed || !tip || getComputedStyle(tip).visibility !== 'visible') return;
    this.dismissed = true;
    this.pressed = false;
    this.clearPress();
    this.cdr.markForCheck();
    // The tile is the tab's parent: the cell on a grid, the title beside the modal's name.
    const tile = this.host.nativeElement.parentElement!;
    const back = (e: Event) => {
      const to = (e as FocusEvent).relatedTarget as Node | null;
      if (e.type === 'focusout' && to && tile.contains(to)) return;
      this.undismiss?.();
      this.undismiss = null;
      this.dismissed = false;
      this.cdr.markForCheck();
    };
    tile.addEventListener('mouseleave', back);
    tile.addEventListener('focusout', back);
    this.undismiss = () => {
      tile.removeEventListener('mouseleave', back);
      tile.removeEventListener('focusout', back);
    };
  }

  /** Takes the listeners that bring a dismissed tip back off its tile. */
  private undismiss: (() => void) | null = null;

  ngOnDestroy(): void {
    this.leaveTile();
    this.clearPress();
    this.undismiss?.();
  }

  private clearPress(): void {
    if (this.pressTimer !== null) clearTimeout(this.pressTimer);
    this.pressTimer = null;
  }
}
