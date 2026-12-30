import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostBinding,
  Input,
  Output,
  inject,
} from '@angular/core';
import { Store } from '@ngrx/store';
import { DeckActions } from '../../store/deck/deck.actions';
import { CollectionCardDto } from '../../models/card.models';
import { finishQuantity, ownedFinishes } from '../../models/card-finishes';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { FinishChange, FinishCounterComponent } from '../finish-counter/finish-counter.component';
import { SelectMenuComponent } from '../select-menu/select-menu.component';
import { BoardKey } from '../board-switch/board-switch.component';

const boards = { main: 'Main', side: 'Side', maybe: 'Maybe' };

/** The card window's one control block. The binder supplies its language and counter.
 * Deck steps address an existing row, never a new printing, board or finish (#850). */
@Component({
  selector: 'app-card-actions',
  standalone: true,
  imports: [SelectMenuComponent, FinishCounterComponent, NeedsConnectionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./card-actions.component.scss'],
  template: `
    <ng-content />
    @if (board) {
      <div class="board-row">
        <span>Board</span>
        @if (chooseBoard && !row) {
          <app-select-menu
            ariaLabel="Board"
            [options]="options"
            [value]="board"
            (valueChange)="boardChange.emit($any($event))"
          />
        } @else {
          <span>{{ boards[board] }}</span>
        }
      </div>
      @if (row) {
        <app-finish-counter [row]="row" [finishes]="[]" (countChange)="step(row, $event, main)" />
      }
      <button
        #main
        type="button"
        class="fc-add"
        [appNeedsConnection]="blocked"
        (click)="activate()"
      >
        <i
          class="bi"
          [class.bi-dash-lg]="remove"
          [class.bi-plus-lg]="!remove"
          aria-hidden="true"
        ></i>
        <span>{{ label || 'Add to ' + boards[board] }}</span>
      </button>
    }
  `,
})
export class CardActionsComponent {
  private readonly store = inject(Store);
  @HostBinding('class.modal-counter') readonly counter = true;
  readonly boards = boards;
  readonly options = Object.entries(boards).map(([value, label]) => ({ value, label }));
  @Input() board: BoardKey | null = null;
  @Input() chooseBoard = false;
  @Input() deckId = '';
  @Input() row: CollectionCardDto | null = null;
  @Input() label = '';
  @Input() remove = false;
  @Input() blocked = false;
  @Output() boardChange = new EventEmitter<BoardKey>();
  @Output() action = new EventEmitter<void>();

  activate() {
    if (this.row) this.step(this.row, { finish: ownedFinishes(this.row)[0], delta: 1 });
    else this.action.emit();
  }

  step(row: CollectionCardDto, { finish, delta }: FinishChange, main?: HTMLButtonElement) {
    if (delta < 0 && finishQuantity(row, finish) === 1) main?.focus({ preventScroll: true });
    this.store.dispatch(
      DeckActions.buildStep({ deckId: this.deckId, row, delta: delta === 1 ? 1 : -1, finish }),
    );
  }
}
