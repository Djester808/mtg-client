import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostBinding,
  inject,
  input,
  output,
  computed,
} from '@angular/core';
import { CurrencyPipe, NgTemplateOutlet } from '@angular/common';
import { ManaCostComponent } from '../../components/mana-cost/mana-cost.component';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { CardDto, CollectionCardDto } from '../../models/card.models';
import { unitPrice } from '../../services/card-grid-filter.service';
import { finishTotal } from '../../models/card-finishes';

@Component({
  selector: 'app-deck-build-row',
  standalone: true,
  imports: [NgTemplateOutlet, ManaCostComponent, CurrencyPipe, NeedsConnectionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './deck-build-row.component.html',
  styleUrl: './deck-build-row.component.scss',
})
export class DeckBuildRowComponent {
  readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly card = input.required<CardDto | null>();
  readonly row = input<CollectionCardDto>();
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
  readonly unowned = input(false);
  readonly step = output<1 | -1>();
  readonly preview = output<void>();
  readonly copies = input<number>();
  readonly count = computed(() => this.copies() ?? (this.row() ? finishTotal(this.row()!) : 0));
  readonly name = computed(() => this.card()?.name ?? 'Unknown card');
  readonly price = computed(() => (this.row() ? unitPrice(this.row()!) : this.card()?.prices?.usd));
  readonly art = computed(() => this.card()?.imageUriNormal || this.card()?.imageUriSmall);
}
