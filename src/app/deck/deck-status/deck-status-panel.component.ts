import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import { DecimalPipe, NgFor, NgIf } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import { CollectionCardDto } from '../../models/card.models';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { DeckFix, DeckProblem, DeckStatus } from './deck-status';

export interface DeckFixRequest {
  fix: DeckFix;
  problem: DeckProblem;
}

/**
 * The body of the deck page's rules drawer (MtgEngine#848): every problem with the card
 * that causes it and the ways to fix it, then every check, passed or not. It warns and never
 * blocks. The drawer around it (header, close, sheet) is the page's.
 */
@Component({
  selector: 'app-deck-status-panel',
  standalone: true,
  imports: [
    DecimalPipe,
    TileArtComponent,
    NgFor,
    NgIf,
    NeedsConnectionDirective,
    LoadErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './deck-status-panel.component.html',
  styleUrls: ['./deck-status-panel.component.scss'],
})
export class DeckStatusPanelComponent {
  @Input({ required: true }) status!: DeckStatus;
  /** Names of the Game Changers in the deck: information, not a broken rule. */
  @Input() gameChangers: string[] = [];
  @Output() readonly fix = new EventEmitter<DeckFixRequest>();
  @Output() readonly openCard = new EventEmitter<CollectionCardDto>();
  @Output() readonly retry = new EventEmitter<void>();

  readonly labels: Record<DeckFix, string> = {
    keep: 'Keep',
    maybe: 'To Maybe',
    remove: 'Remove',
    add: 'Add cards',
    commander: 'Choose commander',
  };

  label(fix: DeckFix, problem: DeckProblem): string {
    return fix === 'keep' ? `Keep ${problem.keep}` : this.labels[fix];
  }

  image(card: CollectionCardDto): string | null {
    return card.cardDetails?.imageUriSmall ?? card.cardDetails?.imageUriNormal ?? null;
  }

  trackProblem(_: number, problem: DeckProblem): string {
    return problem.id;
  }
}
