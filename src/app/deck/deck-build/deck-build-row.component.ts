import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostBinding,
  inject,
  input,
  output,
  computed,
  viewChild,
} from '@angular/core';
import { DecimalPipe, CurrencyPipe, NgTemplateOutlet } from '@angular/common';
import { ManaCostComponent } from '../../components/mana-cost/mana-cost.component';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { CardDto, CollectionCardDto, PrintingDto } from '../../models/card.models';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { unitPrice } from '../../services/card-grid-filter.service';
import { FINISH_PRICE } from '../../components/card-modal/card-modal-price.pipe';
import { finishTotal } from '../../models/card-finishes';
import { LIMIT_REACHED } from '../card-rules';
import { RuleWordsComponent } from '../rule-words.component';

@Component({
  selector: 'app-deck-build-row',
  standalone: true,
  imports: [
    DecimalPipe,
    TileArtComponent,
    NgTemplateOutlet,
    ManaCostComponent,
    CurrencyPipe,
    NeedsConnectionDirective,
    RuleWordsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './deck-build-row.component.html',
  styleUrl: './deck-build-row.component.scss',
})
export class DeckBuildRowComponent {
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly card = input.required<CardDto | null>();
  readonly row = input<CollectionCardDto>();
  readonly picture = viewChild(TileArtComponent);
  readonly failed = computed(() => this.picture()?.failed());
  readonly board = input('Main');
  readonly choosing = input(false);
  readonly search = input(false);
  readonly tile = input(false);
  readonly compact = input(false);
  @HostBinding('class.compact') get isCompact() {
    return this.compact();
  }
  @HostBinding('class.tile') get isTile() {
    return this.tile();
  }
  readonly warnings = input.required<string[]>();
  /** A reached limit alone is information, not a fault. */
  readonly neutral = computed(() => this.warnings().every((word) => word === LIMIT_REACHED));
  readonly unowned = input(false);
  private readonly touch = inject(BreakpointsService).isTouch;
  readonly showCost = computed(() => this.compact() && !this.touch());
  readonly step = output<1 | -1>();
  readonly preview = output<void>();
  readonly copies = input<number>();
  readonly count = computed(() => this.copies() ?? (this.row() ? finishTotal(this.row()!) : 0));
  readonly name = computed(() => this.card()?.name ?? 'Unknown card');
  readonly printing = input<PrintingDto | null>();
  readonly price = computed(() => {
    const row = this.row();
    const printing = this.printing();
    if (!row) {
      const shown = printing ?? this.card();
      return shown?.prices?.[FINISH_PRICE[shown.finishes?.[0] ?? 'nonfoil']];
    }
    if (!printing || !row.cardDetails) return unitPrice(row);
    return unitPrice({ ...row, cardDetails: { ...row.cardDetails, prices: printing.prices } });
  });
  readonly art = computed(() => {
    const picture = this.printing() ?? this.row()?.cardDetails ?? this.card();
    return picture?.imageUriNormal || picture?.imageUriSmall;
  });
}
