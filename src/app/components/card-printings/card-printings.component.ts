import { TileArtComponent } from '../tile-art/tile-art.component';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostBinding,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { PrintingDto } from '../../models/card.models';
import { CollectionOwnershipService } from '../../services/collection-ownership.service';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { chipsPerRow, clampStart, MAX_PER_PAGE, printingLabel } from './printing-chips';

/**
 * The card modal's Printings strip: every printing of the card, a page at a time, the one
 * being viewed marked and the ones the reader owns badged. Choosing one is the host's job
 * (`printingSelect`), as is flipping a double-faced printing (`printingFlip`).
 *
 * Each printing is a button in a list (MtgEngine#463): Tab reaches it, Enter or Space views
 * it, and the viewed one is `aria-current`. Not a radiogroup: a printing carries a second
 * control (its flip), which a radio cannot contain, and the strip pages, so the group's one
 * Tab stop would usually be off the page. A page holds as many chips as the row fits, so
 * none is cut off at a phone's width or at large text.
 *
 * Split out of CardModalComponent, which was near the 500-line limit and over its style
 * budget.
 */
@Component({
  selector: 'app-card-printings',
  standalone: true,
  imports: [TileArtComponent, CommonModule, SetIconComponent],
  templateUrl: './card-printings.component.html',
  styleUrls: ['./card-printings.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardPrintingsComponent implements OnChanges, AfterViewInit, OnDestroy {
  /** The modal places the strip by this class (the foot of its info column, or its sheet). */
  @HostBinding('class.modal-printings-section') readonly section = true;

  private readonly ownership = inject(CollectionOwnershipService);
  private readonly cdr = inject(ChangeDetectorRef);

  @Input() printings: PrintingDto[] = [];
  /** The list has arrived, so an empty one is the answer and not a wait. */
  @Input() loaded = false;
  /** The card the printings belong to; the strip starts again at its first page on a new one. */
  @Input() oracleId: string | null = null;
  @Input() viewedScryfallId: string | null = null;
  /** The printing of the entry the modal was opened from ("Owned" in the accent). */
  @Input() primaryScryfallId: string | null = null;
  /** Whether the viewed printing shows its back face. */
  @Input() flipped = false;

  @Output() printingSelect = new EventEmitter<PrintingDto>();
  @Output() printingFlip = new EventEmitter<PrintingDto>();

  @ViewChild('row') private row?: ElementRef<HTMLElement>;

  /** How many printings a page shows: as many as the row fits, measured. */
  perPage = MAX_PER_PAGE;
  start = 0;

  private resize?: ResizeObserver;
  /** The widest chip seen at the row's current measure; a narrower page cannot widen the page. */
  private widest = 0;
  /** Row width, text size and font: what a chip's width depends on. */
  // mutation-gate equivalent `"Stryker was here!"`: any start value differs from the first real measure, so the first fit resets either way
  private measure = '';

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['oracleId']) this.start = 0;
  }

  /**
   * Only the row is observed. A new text size or font changes its height (the chips' labels
   * grow), a new window its width. Watching the chips too reported the page this method had just drawn
   * back to it in the same frame ("ResizeObserver loop completed with undelivered
   * notifications").
   */
  ngAfterViewInit(): void {
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(this.row!.nativeElement);
  }

  ngOnDestroy(): void {
    this.resize?.disconnect();
  }

  /**
   * Sizes the page to the row. The widest chip is kept until the row's width, the text size
   * or the font changes: recounting from the chips on screen alone would flip between two
   * sizes when one page holds a wider set code than the next (the row's height changes with
   * the page, so it is not part of the measure).
   */
  private fit(): void {
    const row = this.row!.nativeElement;
    const style = getComputedStyle(row);
    const width = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const measure = `${width}|${style.getPropertyValue('--text-scale')}|${style.fontFamily}`;
    if (measure !== this.measure) {
      this.measure = measure;
      this.widest = 0;
    }
    for (const chip of Array.from(row.children))
      this.widest = Math.max(this.widest, chip.getBoundingClientRect().width);
    const fit = chipsPerRow(width, this.widest, parseFloat(style.columnGap));
    // mutation-gate equivalent `false`: the early return skips re-applying the same page size and start, which changes nothing on screen
    if (fit === this.perPage) return;
    this.perPage = fit;
    this.start = clampStart(this.start, fit, this.printings.length);
    // Before the frame paints, so a page too wide for the row is never drawn.
    this.cdr.detectChanges();
  }

  ownsPrinting(id: string): boolean {
    const count = this.ownership.count(this.oracleId ?? '', id);
    return !!count && count.normal + count.foil + count.etched > 0;
  }

  label(p: PrintingDto): string {
    return printingLabel(p, this.ownsPrinting(p.scryfallId));
  }

  // mutation-gate equivalent `() => undefined`: one equal key for every chip still reuses the elements in place; the bindings redraw them
  readonly byId = (_: number, p: PrintingDto) => p.scryfallId;

  private sliceMemo: {
    printings: PrintingDto[];
    start: number;
    size: number;
    value: PrintingDto[];
  } | null = null;

  get slice(): PrintingDto[] {
    const m = this.sliceMemo;
    if (m && m.printings === this.printings && m.start === this.start && m.size === this.perPage)
      return m.value;
    const value = this.printings.slice(this.start, this.start + this.perPage);
    this.sliceMemo = { printings: this.printings, start: this.start, size: this.perPage, value };
    return value;
  }
  /** More printings than one page holds, so the strip has arrows. */
  get paged(): boolean {
    return this.printings.length > this.perPage;
  }
  get canPrev(): boolean {
    return this.start > 0;
  }
  get canNext(): boolean {
    return this.start + this.perPage < this.printings.length;
  }
  /** An arrow at the end stays focusable (aria-disabled), so a press there must do nothing. */
  prev(): void {
    this.turnTo(Math.max(0, this.start - this.perPage));
  }
  next(): void {
    this.turnTo(clampStart(this.start + this.perPage, this.perPage, this.printings.length));
  }

  /**
   * Draws the new page, then measures it: a page with a wider set code does not resize the
   * row, so the observer would not report it, and its last chip would run past the edge.
   */
  private turnTo(start: number): void {
    this.start = start;
    this.cdr.detectChanges();
    this.fit();
  }
}
