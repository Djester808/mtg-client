import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DeckDetailDto } from '../../services/deck-api.service';
import { CollectionCardDto } from '../../models/card.models';
import {
  SelectMenuComponent,
  SelectMenuOption,
} from '../../components/select-menu/select-menu.component';
import { DeckCommanders } from '../deck-commanders';
import { COMMANDER_PROBLEMS } from '../deck-legality.service';

@Component({
  selector: 'app-secondary-commander',
  standalone: true,
  imports: [CommonModule, SelectMenuComponent],
  template: `
    <div class="label">Second commander</div>
    <app-select-menu
      ariaLabel="Second commander"
      [options]="options"
      [value]="deck.secondaryCommanderOracleId ?? ''"
      (valueChange)="selected.emit($event || null)"
      placeholder="None"
    />
    <p *ngIf="!incompatible">
      Choose a legendary card already in this deck. Both need matching partner abilities.
    </p>
    <p *ngIf="incompatible" class="problem" role="status">{{ incompatibleText }}</p>
    <button *ngIf="card as selectedCard" type="button" (click)="details.emit(selectedCard)">
      View card details
    </button>
  `,
  styleUrls: ['./secondary-commander.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecondaryCommanderComponent {
  @Input({ required: true }) deck!: DeckDetailDto;
  @Output() selected = new EventEmitter<string | null>();
  @Output() details = new EventEmitter<CollectionCardDto>();
  get options(): SelectMenuOption[] {
    return [
      { value: '', label: 'None' },
      ...DeckCommanders.candidates(this.deck).map((card) => ({
        value: card.oracleId,
        label: card.cardDetails?.name ?? card.oracleId,
      })),
    ];
  }
  readonly incompatibleText = COMMANDER_PROBLEMS.IncompatiblePair;
  /** The server's verdict on the pair (CR 702.124), not a client re-check. */
  get incompatible(): boolean {
    return this.deck.legality?.issues.includes('IncompatiblePair') ?? false;
  }
  get card(): CollectionCardDto | undefined {
    return this.deck.cards.find((card) => card.oracleId === this.deck.secondaryCommanderOracleId);
  }
}
