import { DecimalPipe, NgFor } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

/** The three boards a deck's cards sit on. */
export type BoardKey = 'main' | 'side' | 'maybe';

interface Board {
  readonly key: BoardKey;
  /** The short name a narrow switch shows; `suffix` completes it to the full one. */
  readonly short: string;
  readonly suffix: string;
  readonly title: string;
}

const BOARDS: readonly Board[] = [
  { key: 'main', short: 'Main', suffix: 'board', title: 'View main deck cards' },
  { key: 'side', short: 'Side', suffix: 'board', title: 'View sideboard cards' },
  { key: 'maybe', short: 'Maybe', suffix: 'board', title: 'View maybeboard cards' },
];

/**
 * The board switch on the deck page and the forum post (MtgEngine#510, #530): Mainboard,
 * Sideboard, Maybeboard, each with its card count. One of N, so it is the app's segmented
 * control (`ctl-segmented`): one frame, the accent thumb under the board on show, an option
 * `--ctl-h` tall. It is a radio group named "Board" (MtgEngine#588): the board on show is the
 * checked radio and the group's one Tab stop, and `appTabKeys` lets all four arrows choose.
 *
 * It reflows rather than overlapping or panning when the text outgrows its width: full names
 * in a row, then short names ("Main (60)") in a row, then full names stacked, then short names
 * stacked. A name and its count stay on one line at every step (MtgEngine#562). The steps are
 * container queries in `ch` of the option font, so they move with the text size and the face.
 * The page owns the choice and hears a change through `activeChange`.
 */
@Component({
  selector: 'app-board-switch',
  standalone: true,
  imports: [DecimalPipe, NgFor, TabKeysDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="board-tabs"
      role="radiogroup"
      aria-label="Board"
      appTabKeys
      [style.--seg-count]="shown.length"
      [style.--seg-index]="index"
    >
      <span class="ctl-seg-thumb" aria-hidden="true"></span>
      <button
        *ngFor="let board of shown"
        type="button"
        role="radio"
        class="board-tab"
        [class.is-bumped]="bumped === board.key"
        [attr.aria-checked]="active === board.key"
        [attr.tabindex]="active === board.key ? 0 : -1"
        [title]="board.title"
        (click)="activeChange.emit(board.key)"
      >
        <span class="board-tab-name"
          >{{ board.short
          }}<span class="board-tab-suffix">{{ shortNames ? '' : board.suffix }}</span></span
        >&ngsp;<span class="board-tab-count">({{ counts[board.key] | number }})</span>
      </button>
    </div>
  `,
  styleUrls: ['./board-switch.component.scss'],
})
export class BoardSwitchComponent {
  /** The boards offered, in this order; the main board is always among them. */
  @Input() set boards(keys: readonly BoardKey[]) {
    this.shown = BOARDS.filter((b) => b.key === 'main' || keys.includes(b.key));
  }
  @Input() shortNames = false;
  /** Cards on each board, copies counted. */
  @Input({ required: true }) counts!: Readonly<Record<BoardKey, number>>;
  /** The board on show. */
  @Input({ required: true }) active!: BoardKey;
  /** The board that just received a card; it plays the landing bump. */
  @Input() bumped: BoardKey | null = null;
  /** The board the user picked. */
  @Output() activeChange = new EventEmitter<BoardKey>();

  protected shown: readonly Board[] = BOARDS;

  /** Where the thumb sits: the board on show's place among the options. */
  protected get index(): number {
    return this.shown.findIndex((b) => b.key === this.active);
  }
}
