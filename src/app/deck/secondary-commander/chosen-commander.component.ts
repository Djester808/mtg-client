import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { ManaCostComponent } from '../../components/mana-cost/mana-cost.component';
import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import { CollectionCardDto } from '../../models/card.models';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { RuleWordsComponent } from '../rule-words.component';

@Component({
  selector: 'app-chosen-commander',
  standalone: true,
  imports: [TileArtComponent, ManaCostComponent, NeedsConnectionDirective, RuleWordsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="picture"
      [attr.aria-label]="'View details of ' + (card.cardDetails?.name ?? card.oracleId)"
      [attr.aria-description]="art.failed() ? 'Picture didn\\'t load' : null"
      (click)="details.emit(card)"
    >
      <!-- The name stands below the picture, so a failed one shows the icon alone. -->
      <app-tile-art
        #art
        framed
        [src]="
          card.cardDetails?.imageUriArtCrop ||
          card.cardDetails?.imageUriNormal ||
          card.cardDetails?.imageUriLarge ||
          card.cardDetails?.imageUriSmall ||
          null
        "
      />
    </button>
    <div class="text">
      <div class="copy">
        <strong>{{ card.cardDetails?.name ?? card.oracleId }}</strong>
        @if (card.cardDetails; as info) {
          <div class="meta">
            {{ info.subtypes.includes('Background') ? 'Background' : info.cardTypes.join(' ') }}
            <app-mana-cost [cost]="'{' + (info.colorIdentity.join('}{') || 'C') + '}'" />
          </div>
        }
        @if (problems.length) {
          <strong class="rule-reason"><app-rule-words [words]="problems" /></strong>
        }
      </div>
      <div class="actions">
        @if (canChange) {
          <button
            type="button"
            class="change cp-search-btn"
            appNeedsConnection
            [offButFocusable]="busy"
            [attr.aria-label]="'Change ' + (card.cardDetails?.name ?? card.oracleId)"
            (click)="busy || changeRequested.emit()"
          >
            <i class="bi bi-search" aria-hidden="true"></i> Change
          </button>
        }
        <button
          type="button"
          class="remove"
          appNeedsConnection
          [offButFocusable]="busy"
          [attr.aria-label]="'Remove ' + (card.cardDetails?.name ?? card.oracleId)"
          (click)="busy || remove.emit()"
        >
          <!-- A ringed cross fills its box as the lens does; a bare one leaves a wider gap. -->
          <i class="bi bi-x-circle" aria-hidden="true"></i> Remove
        </button>
      </div>
    </div>
  `,
  styleUrl: './chosen-commander.component.scss',
})
export class ChosenCommanderComponent {
  @Input({ required: true }) card!: CollectionCardDto;
  @Input() canChange = true;
  /** The rules this commander breaks, as the server judged its row. */
  @Input() problems: string[] = [];
  /** A commander is being saved: the controls wait, and keep focus. */
  @Input() busy = false;
  @Output() details = new EventEmitter<CollectionCardDto>();
  @Output() changeRequested = new EventEmitter<void>();
  @Output() remove = new EventEmitter<void>();
}
