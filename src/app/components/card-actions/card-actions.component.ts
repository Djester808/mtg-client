import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  HostBinding,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { Store } from '@ngrx/store';
import { DeckActions } from '../../store/deck/deck.actions';
import { CollectionCardDto } from '../../models/card.models';
import { finishInfo, finishQuantity, ownedFinishes } from '../../models/card-finishes';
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
        @if (chooseBoard) {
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
        <app-finish-counter
          [class.settling]="settling === 'counter'"
          [row]="row"
          [finishes]="[]"
          (countChange)="step(row, $event, main)"
        />
      }
      <button
        #main
        type="button"
        class="fc-add"
        [class.is-remove]="remove"
        [class.settling]="settling === 'main'"
        [appNeedsConnection]="blocked"
        (click)="activate()"
        (keydown.enter)="onEnter($event)"
      >
        <i
          class="bi"
          [class.bi-check-lg]="done"
          [class.bi-dash-lg]="!done && remove"
          [class.bi-plus-lg]="!done && !remove"
          aria-hidden="true"
        ></i>
        <span>{{ label || words(board) }}</span>
      </button>
    }
  `,
})
export class CardActionsComponent implements OnChanges, OnDestroy {
  private readonly store = inject(Store);
  private readonly cdr = inject(ChangeDetectorRef);
  /** A finish row has just come or gone, moving the controls under the finger: a second tap
   * aimed at one must not land on the other. A new row holds the counter (the main button
   * moved down), a lost one holds the main button (it moved up). Not the keyboard. */
  settling: 'counter' | 'main' | null = null;
  private settle?: ReturnType<typeof setTimeout>;
  @HostBinding('class.modal-counter') readonly counter = true;
  readonly boards = boards;
  readonly options = Object.entries(boards).map(([value, label]) => ({ value, label }));
  @Input() board: BoardKey | null = null;
  @Input() chooseBoard = false;
  @Input() deckId = '';
  @Input() row: CollectionCardDto | null = null;
  @Input() label = '';
  @Input() remove = false;
  /** The press is done and the window is closing: the button states the result. */
  @Input() done = false;
  @Input() blocked = false;
  @Output() boardChange = new EventEmitter<BoardKey>();
  @Output() action = new EventEmitter<void>();

  ngOnChanges({ row }: SimpleChanges): void {
    if (!row || row.firstChange) return;
    const rows = (value: CollectionCardDto | null) => (value ? ownedFinishes(value).length : 0);
    const gained = rows(row.currentValue) - rows(row.previousValue);
    if (!gained) return;
    this.settling = gained > 0 ? 'counter' : 'main';
    clearTimeout(this.settle);
    this.settle = setTimeout(() => {
      this.settling = null;
      this.cdr.markForCheck();
    }, 400);
  }

  ngOnDestroy(): void {
    clearTimeout(this.settle);
  }

  /** The main button's words, naming the finish it adds when the row holds more than one. */
  words(board: BoardKey): string {
    const held = this.row ? ownedFinishes(this.row) : [];
    const finish = held.length > 1 ? ' ' + finishInfo(held[0]).short : '';
    return `Add${finish} to ${boards[board]}`;
  }

  /** A held Enter clicks again for every repeat; one press is one copy. */
  onEnter(event: Event): void {
    if ((event as KeyboardEvent).repeat) event.preventDefault();
  }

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
