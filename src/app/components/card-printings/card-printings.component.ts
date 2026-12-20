import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { PrintingDto } from '../../models/card.models';
import { CollectionOwnershipService } from '../../services/collection-ownership.service';
import { SetIconComponent } from '../set-icon/set-icon.component';

/**
 * The card modal's Printings strip: every printing of the card, a page at a time, the one
 * being viewed marked and the ones the reader owns badged. Choosing one is the host's job
 * (`printingSelect`), as is flipping a double-faced printing (`printingFlip`).
 *
 * Split out of CardModalComponent, which was near the 500-line limit and over its style
 * budget.
 */
@Component({
  selector: 'app-card-printings',
  standalone: true,
  imports: [CommonModule, SetIconComponent],
  templateUrl: './card-printings.component.html',
  styleUrls: ['./card-printings.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'modal-printings-section' },
})
export class CardPrintingsComponent implements OnChanges {
  private readonly ownership = inject(CollectionOwnershipService);

  @Input() printings: PrintingDto[] = [];
  /** The card the printings belong to; the strip starts again at its first page on a new one. */
  @Input() oracleId: string | null = null;
  @Input() viewedScryfallId: string | null = null;
  /** The printing of the entry the modal was opened from ("Owned" in the accent). */
  @Input() primaryScryfallId: string | null = null;
  /** Whether the viewed printing shows its back face. */
  @Input() flipped = false;

  @Output() printingSelect = new EventEmitter<PrintingDto>();
  @Output() printingFlip = new EventEmitter<PrintingDto>();

  readonly CAROUSEL_PAGE = 5;
  carouselStart = 0;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['oracleId']) this.carouselStart = 0;
  }

  ownsPrinting(id: string): boolean {
    const count = this.ownership.count(this.oracleId ?? '', id);
    return !!count && count.normal + count.foil + count.etched > 0;
  }

  private carouselMemo: { printings: PrintingDto[]; start: number; value: PrintingDto[] } | null =
    null;

  get carouselSlice(): PrintingDto[] {
    const m = this.carouselMemo;
    if (m && m.printings === this.printings && m.start === this.carouselStart) return m.value;
    const value = this.printings.slice(this.carouselStart, this.carouselStart + this.CAROUSEL_PAGE);
    this.carouselMemo = { printings: this.printings, start: this.carouselStart, value };
    return value;
  }
  /** More printings than one page holds, so the carousel has arrows. */
  get carouselPages(): boolean {
    return this.printings.length > this.CAROUSEL_PAGE;
  }
  get carouselCanPrev(): boolean {
    return this.carouselStart > 0;
  }
  get carouselCanNext(): boolean {
    return this.carouselStart + this.CAROUSEL_PAGE < this.printings.length;
  }
  carouselPrev(): void {
    this.carouselStart = Math.max(0, this.carouselStart - this.CAROUSEL_PAGE);
  }
  carouselNext(): void {
    this.carouselStart = Math.min(
      Math.max(0, this.printings.length - this.CAROUSEL_PAGE),
      this.carouselStart + this.CAROUSEL_PAGE,
    );
  }

  flipToPrintingBack(p: PrintingDto, e: MouseEvent): void {
    e.stopPropagation();
    this.printingFlip.emit(p);
  }
}
